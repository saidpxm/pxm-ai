#!/usr/bin/env node
/**
 * Stages the pinned llama.cpp CPU runtime next to the Tauri shell so desktop
 * builds work fully offline after model download. Files land in
 * apps/desktop-mobile/src-tauri/resources/llama and are bundled as a resource.
 *
 * Supply-chain rules:
 *   - the llama.cpp release tag and every archive SHA-256 are pinned below;
 *   - the archive is hashed before anything is extracted;
 *   - only the llama-server binary, its shared libraries and license are copied.
 *
 * Usage: pnpm runtime:fetch
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LLAMA_RELEASE = "b13603";

const ASSETS = {
  win32: {
    arch: "x64",
    file: `llama-${LLAMA_RELEASE}-bin-win-cpu-x64.zip`,
    sha256: "e6fe60f28035115261acb700709151f354750a941258ba544184abfe185f8aee",
  },
  linux: {
    arch: "x64",
    file: `llama-${LLAMA_RELEASE}-bin-ubuntu-x64.tar.gz`,
    sha256: "6d45bc2528480e48b12708ca6432321987ffa984f7dbecbe53376ee93987e715",
  },
  darwin: {
    arch: "arm64",
    file: `llama-${LLAMA_RELEASE}-bin-macos-arm64.tar.gz`,
    sha256: "31e72f2d28112a66f9e74eba0fee6a46d84c58bcd55a7d61022d164d59a79287",
  },
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(root, "apps/desktop-mobile/src-tauri/resources/llama");

function fail(message) {
  console.error(`fetch-llama-runtime: ${message}`);
  process.exit(1);
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function ensureDirectory(path) {
  mkdirSync(path, { recursive: true });
}

function copyRequired(sourceDir, name, targetName = name) {
  const source = join(sourceDir, name);
  if (!existsSync(source)) fail(`expected ${name} in the extracted llama.cpp archive`);
  copyFileSync(source, join(outDir, targetName));
}

function copyMatching(sourceDir, pattern, mode) {
  const matches = readdirSync(sourceDir).filter((name) => pattern.test(name));
  if (matches.length === 0) fail(`no files matched ${pattern} in the extracted archive`);
  for (const name of matches) {
    const target = join(outDir, name);
    copyFileSync(join(sourceDir, name), target);
    if (mode !== undefined) chmodSync(target, mode);
  }
  return matches.length;
}

async function main() {
  const platform = process.platform;
  const asset = ASSETS[platform];
  if (!asset) fail(`unsupported platform ${platform}; the runtime is staged on Windows, Linux and macOS only`);
  // The macOS archive is Apple silicon. A cross-compiled aarch64 DMG may be
  // produced on either an Intel or an arm64 runner, so only the host arch of
  // the natively executed Linux/Windows runtimes has to match.
  if (platform !== "darwin" && process.arch !== asset.arch) {
    fail(`this runtime targets ${asset.arch}, but the current host is ${process.arch}`);
  }

  const url = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_RELEASE}/${asset.file}`;
  console.log(`fetch-llama-runtime: downloading ${url}`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);
  let archive;
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: { Accept: "application/octet-stream", "User-Agent": "PXM-AI-build/1.0" },
    });
    if (!response.ok) fail(`download failed with HTTP ${response.status}`);
    archive = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    fail(`download error: ${error instanceof Error ? error.message : "unknown"}`);
  } finally {
    clearTimeout(timer);
  }

  const actual = sha256(archive);
  if (actual !== asset.sha256) {
    fail(`archive checksum mismatch for ${asset.file}: expected ${asset.sha256}, got ${actual}`);
  }

  const workDir = mkdtempSync(join(tmpdir(), "pxm-llama-"));
  try {
    const archivePath = join(workDir, asset.file);
    writeFileSync(archivePath, archive);
    const extractDir = join(workDir, "extract");
    ensureDirectory(extractDir);
    // bsdtar on Windows runners extracts zip; GNU tar handles tar.gz on Linux/macOS.
    execFileSync("tar", ["-xf", archivePath, "-C", extractDir], { stdio: "inherit" });

    const serverName = platform === "win32" ? "llama-server.exe" : "llama-server";
    const roots = readdirSync(extractDir).filter((name) => statSync(join(extractDir, name)).isDirectory());
    const llamaRoot = roots.find((name) => name.startsWith("llama-"));
    // Windows release zips extract files directly at the archive root, while
    // Linux and macOS tarballs wrap them in a llama-<tag>/ directory.
    const sourceDir = llamaRoot
      ? join(extractDir, llamaRoot)
      : existsSync(join(extractDir, serverName))
        ? extractDir
        : "";
    if (!sourceDir || !existsSync(join(sourceDir, serverName))) {
      fail(`extracted archive has no ${serverName}`);
    }

    rmSync(outDir, { recursive: true, force: true });
    ensureDirectory(outDir);

    let copied = 0;
    if (platform === "win32") {
      for (const name of ["llama-server.exe", "llama-server-impl.dll", "llama-common.dll", "llama.dll", "libomp.dll", "mtmd.dll"]) {
        copyRequired(sourceDir, name);
        copied += 1;
      }
      copied += copyMatching(sourceDir, /^ggml.*\.dll$/i);
      // The official Windows archive links against the MSVC 2015-2022 runtime.
      // Bundle the redistributable DLLs installed with the runner's build tools
      // so the app starts on a clean Windows machine without a separate install.
      const systemRoot = process.env.SystemRoot ?? "C:\\Windows";
      for (const name of ["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"]) {
        const systemDll = join(systemRoot, "System32", name);
        if (!existsSync(systemDll)) fail(`Microsoft VC++ runtime ${name} is missing from ${systemDll}`);
        copyFileSync(systemDll, join(outDir, name));
        copied += 1;
      }
    } else if (platform === "linux") {
      copyRequired(sourceDir, "llama-server");
      chmodSync(join(outDir, "llama-server"), 0o755);
      copied += 1;
      copied += copyMatching(sourceDir, /^lib.*\.so(\.|$)/, 0o644);
    } else {
      copyRequired(sourceDir, "llama-server");
      chmodSync(join(outDir, "llama-server"), 0o755);
      copied += 1;
      copied += copyMatching(sourceDir, /^lib.*\.dylib$/, 0o644);
    }

    const license = join(sourceDir, "LICENSE");
    if (existsSync(license)) copyFileSync(license, join(outDir, "LICENSE.llama.cpp"));

    const serverPath = join(outDir, serverName);
    if (!existsSync(serverPath) || statSync(serverPath).size === 0) fail("llama-server binary was not staged");
    console.log(`fetch-llama-runtime: staged ${copied + 1} files for ${platform}-${asset.arch} in ${outDir}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : "unexpected failure");
});
