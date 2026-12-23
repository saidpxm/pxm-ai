#!/usr/bin/env tsx
/**
 * Builds the PXM AI 1.0 release manifest and SHA256SUMS.txt from the real
 * artifacts produced by CI, validated against the shared ReleaseManifestSchema.
 *
 * Usage:
 *   pnpm release:manifest --dist ./release-artifacts --out ./release-artifacts
 *   pnpm release:manifest --verify --dist ./release-artifacts
 *
 * Model checksum resolution order:
 *   1. PXM_MODEL_SHA256 + PXM_MODEL_SIZE_BYTES (or --model-sha256 / --model-size)
 *   2. Ollama registry manifest for saidpxm/pxm-1.0 (GGUF layer digest + size)
 * No placeholder values are ever written.
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  DOWNLOADS,
  GGUF,
  MODEL,
  RELEASE_FILES,
  ReleaseManifestSchema,
  SHA256_HEX,
  expectedArtifactFile,
  type DownloadId,
  type ReleaseArtifact,
  type ReleaseManifest,
} from "../packages/model-meta/src/index.ts";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function fail(message: string): never {
  console.error(`release-manifest: ${message}`);
  process.exit(1);
}

async function sha256File(path: string): Promise<{ sha256: string; sizeBytes: number }> {
  const hash = createHash("sha256");
  let sizeBytes = 0;
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const stream = createReadStream(path);
    stream.on("data", (chunk) => {
      sizeBytes += chunk.length;
      hash.update(chunk);
    });
    stream.on("end", () => resolvePromise());
    stream.on("error", (error) => rejectPromise(error));
  });
  return { sha256: hash.digest("hex"), sizeBytes };
}

interface OllamaManifest {
  layers?: Array<{ mediaType?: string; digest?: string; size?: number }>;
}

async function resolveModelFromOllamaRegistry(): Promise<{ sha256: string; sizeBytes: number; sourceUrl: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`https://registry.ollama.ai/v2/${MODEL.id}/manifests/latest`, {
      headers: {
        Accept: "application/vnd.docker.distribution.manifest.v2+json",
        "User-Agent": "PXM-AI-release-tooling/1.0",
      },
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) fail(`Ollama registry returned HTTP ${response.status}`);
    const manifest = (await response.json()) as OllamaManifest;
    if (!Array.isArray(manifest.layers)) fail("Ollama registry returned an unexpected manifest payload");
    const layer = manifest.layers.find((entry) => entry.mediaType === "application/vnd.ollama.image.model");
    if (!layer) fail("Ollama manifest does not contain a model layer");
    const digest = layer.digest ?? "";
    if (!/^sha256:[a-f0-9]{64}$/.test(digest)) fail("Ollama manifest did not include a valid model digest");
    const sha256 = digest.slice("sha256:".length);
    const sizeBytes = layer.size ?? 0;
    if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > GGUF.maxBytes) {
      fail("Ollama manifest included an invalid model size");
    }
    const sourceUrl = `https://registry.ollama.ai/v2/${MODEL.id}/blobs/${digest}`;
    return { sha256, sizeBytes, sourceUrl };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveModel(): Promise<{ sha256: string; sizeBytes: number; sourceUrl: string }> {
  const envSha = process.env.PXM_MODEL_SHA256 ?? arg("model-sha256");
  const envSize = process.env.PXM_MODEL_SIZE_BYTES ?? arg("model-size");
  const sourceUrl = GGUF.url;
  if (envSha || envSize) {
    const sha256 = (envSha ?? "").trim().toLowerCase();
    const sizeBytes = Number(envSize);
    if (!SHA256_HEX.test(sha256)) fail("PXM_MODEL_SHA256 must be a lowercase 64-character hex digest");
    if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > GGUF.maxBytes) {
      fail("PXM_MODEL_SIZE_BYTES must be a positive integer within the GGUF limit");
    }
    return { sha256, sizeBytes, sourceUrl };
  }
  return resolveModelFromOllamaRegistry();
}

function artifactPath(distDir: string, id: DownloadId): string {
  const expected = expectedArtifactFile(id);
  const path = join(distDir, expected);
  if (!existsSync(path)) fail(`missing artifact ${expected} in ${distDir}`);
  return path;
}

async function collectArtifacts(distDir: string): Promise<ReleaseArtifact[]> {
  const artifacts: ReleaseArtifact[] = [];
  for (const target of DOWNLOADS) {
    const path = artifactPath(distDir, target.id);
    const stats = statSync(path);
    if (!stats.isFile() || stats.size <= 0) fail(`artifact ${target.file} is empty`);
    if (stats.size > 2 * 1024 * 1024 * 1024) fail(`artifact ${target.file} exceeds the 2 GiB manifest limit`);
    const { sha256, sizeBytes } = await sha256File(path);
    artifacts.push({ id: target.id, file: target.file, sha256, sizeBytes });
  }
  return artifacts;
}

function sumsText(artifacts: ReleaseArtifact[]): string {
  return (
    artifacts
      .map((artifact) => `${artifact.sha256}  ${artifact.file}`)
      .join("\n") + "\n"
  );
}

async function verify(outDir: string, distDir: string): Promise<void> {
  const manifestPath = join(outDir, RELEASE_FILES.manifest);
  const sumsPath = join(outDir, RELEASE_FILES.checksums);
  const expectedTag = (process.env.RELEASE_TAG ?? process.env.GITHUB_REF_NAME ?? "").trim();
  if (!existsSync(manifestPath)) fail(`missing ${manifestPath}`);
  if (!existsSync(sumsPath)) fail(`missing ${sumsPath}`);

  const parsed = ReleaseManifestSchema.safeParse(JSON.parse(readFileSync(manifestPath, "utf8")));
  if (!parsed.success) fail(`manifest failed schema validation: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  const manifest = parsed.data;

  if (manifest.tag !== `v${MODEL.version}`) {
    fail(`manifest tag ${manifest.tag} does not match v${MODEL.version}`);
  }
  if (expectedTag && manifest.tag !== expectedTag) {
    fail(`manifest tag ${manifest.tag} does not match requested tag ${expectedTag}`);
  }

  if (manifest.artifacts.length !== DOWNLOADS.length) {
    fail(`manifest must list all ${DOWNLOADS.length} platform artifacts`);
  }
  for (const target of DOWNLOADS) {
    const artifact = manifest.artifacts.find((entry) => entry.id === target.id);
    if (!artifact) fail(`manifest is missing artifact ${target.id}`);
    if (artifact.file !== target.file) fail(`artifact ${target.id} has unexpected file name ${artifact.file}`);
    const path = artifactPath(distDir, target.id);
    const { sha256, sizeBytes } = await sha256File(path);
    if (sha256 !== artifact.sha256) fail(`checksum mismatch for ${target.file}`);
    if (sizeBytes !== artifact.sizeBytes) fail(`size mismatch for ${target.file}`);
  }

  if (sumsText(manifest.artifacts) !== readFileSync(sumsPath, "utf8")) {
    fail("SHA256SUMS.txt does not match the manifest");
  }
  if (!manifest.artifacts.some((artifact) => artifact.file.endsWith(".dmg"))) {
    fail("macOS .dmg artifact is missing from the manifest");
  }
  console.log(
    `release-manifest: verified ${manifest.tag} — ${manifest.artifacts.length} artifacts, model ${manifest.model.file} ${manifest.model.sha256.slice(0, 12)}…`,
  );
}

async function generate(outDir: string, distDir: string): Promise<void> {
  const tag = (arg("tag") ?? process.env.RELEASE_TAG ?? process.env.GITHUB_REF_NAME ?? `v${MODEL.version}`).trim();
  if (tag !== `v${MODEL.version}`) {
    fail(`tag ${tag} does not match the release version v${MODEL.version}; update model-meta, artifact names and docs together`);
  }
  const publishedAt = process.env.PXM_PUBLISHED_AT ?? arg("published-at") ?? new Date().toISOString();

  const [artifacts, model] = await Promise.all([collectArtifacts(distDir), resolveModel()]);
  const candidate = {
    schemaVersion: 1 as const,
    version: MODEL.version,
    tag,
    publishedAt,
    model: {
      id: MODEL.id,
      file: MODEL.ggufFile,
      sha256: model.sha256,
      sizeBytes: model.sizeBytes,
      sourceUrl: model.sourceUrl,
    },
    artifacts,
  };

  const parsed = ReleaseManifestSchema.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    fail(`generated manifest is invalid: ${issue ? `${issue.path.join(".")} ${issue.message}` : "unknown error"}`);
  }

  const manifestPath = join(outDir, RELEASE_FILES.manifest);
  writeFileSync(manifestPath, `${JSON.stringify(parsed.data, null, 2)}\n`, "utf8");
  writeFileSync(join(outDir, RELEASE_FILES.checksums), sumsText(parsed.data.artifacts), "utf8");
  console.log(`release-manifest: wrote ${manifestPath} (${parsed.data.artifacts.length} artifacts)`);
  console.log(`release-manifest: wrote ${join(outDir, RELEASE_FILES.checksums)}`);
  console.log(`release-manifest: model ${parsed.data.model.file} ${parsed.data.model.sizeBytes} bytes`);
}

async function main(): Promise<void> {
  const distDir = resolve(arg("dist") ?? process.env.RELEASE_ARTIFACTS_DIR ?? "release-artifacts");
  const outDir = resolve(arg("out") ?? distDir);
  if (flag("verify")) {
    await verify(outDir, distDir);
  } else {
    await generate(outDir, distDir);
  }
}

main().catch((error: unknown) => {
  console.error(`release-manifest: ${error instanceof Error ? error.message : "unexpected failure"}`);
  process.exit(1);
});
