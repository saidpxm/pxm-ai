import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { GGUF, MODEL } from "@pxm/model-meta";
import { createApp, type AppDeps } from "../src/app.js";
import { TEST_BASE_ENV, loadConfig, type AppConfig } from "../src/config.js";

export const ALLOWED = "https://pxm.example";
export const TOKEN = "test-token-123";
export const TOKEN_HASH = createHash("sha256").update(TOKEN, "utf8").digest("hex");

export function makeConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    ...TEST_BASE_ENV,
    RATE_LIMIT_MAX: "1000",
    TELEMETRY_RATE_MAX: "1000",
    CHAT_RATE_MAX: "1000",
    ...overrides,
  });
}

export function makeApp(overrides: Record<string, string> = {}, deps: AppDeps = {}) {
  const config = makeConfig(overrides);
  const app = createApp(config, deps);
  return { app, config };
}

export function post(
  app: ReturnType<typeof createApp>,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ALLOWED, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

export const VALID_TELEMETRY = { artifact: "windows", version: MODEL.version, source: "web" } as const;

export const RELEASE_MANIFEST = {
  schemaVersion: 1,
  version: MODEL.version,
  tag: "v1.0.0",
  publishedAt: "2026-12-22T00:00:00.000Z",
  model: {
    id: MODEL.id,
    file: MODEL.ggufFile,
    sha256: "a".repeat(64),
    sizeBytes: 1_300_000_000,
    sourceUrl: GGUF.url,
  },
  artifacts: [
    { id: "windows", file: "PXM-AI-1.0.0-x64-setup.exe", sha256: "b".repeat(64), sizeBytes: 1000 },
    { id: "linux-appimage", file: "PXM-AI-1.0.0-x86_64.AppImage", sha256: "c".repeat(64), sizeBytes: 1000 },
    { id: "macos", file: "PXM-AI-1.0.0-aarch64.dmg", sha256: "d".repeat(64), sizeBytes: 1000 },
    { id: "android", file: "PXM-AI-1.0.0-arm64.apk", sha256: "e".repeat(64), sizeBytes: 1000 },
  ],
} as const;

export function responseJson(response: Response): Promise<Record<string, unknown>> {
  return response.json() as Promise<Record<string, unknown>>;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function failingFetch(): AppDeps["fetch"] {
  return vi.fn(async () => {
    throw new Error("network-down");
  }) as unknown as AppDeps["fetch"];
}
