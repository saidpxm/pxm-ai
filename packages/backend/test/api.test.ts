import { describe, expect, it } from "vitest";
import { MODEL } from "@pxm/model-meta";
import {
  ALLOWED,
  RELEASE_MANIFEST,
  VALID_TELEMETRY,
  failingFetch,
  jsonResponse,
  makeApp,
  post,
  responseJson,
} from "./helpers.js";

describe("health, model and release metadata", () => {
  it("serves health inside the envelope with security headers", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/health", { headers: { origin: ALLOWED } });
    expect(res.status).toBe(200);
    const body = await responseJson(res);
    expect((body.data as { status: string }).status).toBe("ok");
    const meta = body.meta as { requestId: string };
    expect(meta.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get("x-request-id")).toBe(meta.requestId);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-powered-by")).toBeNull();
    expect(res.headers.get("access-control-allow-origin")).toBe(ALLOWED);
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("rejects unexpected query parameters", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/health?debug=1");
    expect(res.status).toBe(400);
    const body = await responseJson(res);
    expect((body.error as { code: string }).code).toBe("VALIDATION_ERROR");
  });

  it("returns model metadata including the fixed source URL", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/model");
    expect(res.status).toBe(200);
    const body = await responseJson(res);
    const data = body.data as Record<string, unknown>;
    expect(data.id).toBe(MODEL.id);
    expect(data.file).toBe("PXM-1.0.Q4_K_M.gguf");
    expect(String(data.sourceUrl)).toBe(
      "https://registry.ollama.ai/v2/saidpxm/pxm-1.0/blobs/sha256:341066f246d881afbc423fbb167d05a3fbee614b15b275a8860313562e345752",
    );
  });

  it("lists Windows, Linux AppImage, macOS dmg and Android APK downloads", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/releases/latest");
    expect(res.status).toBe(200);
    const text = await res.text();
    const data = (JSON.parse(text) as { data: Record<string, unknown> }).data;
    expect(data.manifestStatus).toBe("unavailable");
    expect(data.manifest).toBeNull();
    const downloads = data.downloads as Array<{ id: string; file: string; url: string }>;
    expect(downloads.map((item) => item.id)).toEqual(["windows", "linux-appimage", "macos", "android"]);
    expect(downloads.map((item) => item.file)).toEqual([
      "PXM-AI-1.0.0-x64-setup.exe",
      "PXM-AI-1.0.0-x86_64.AppImage",
      "PXM-AI-1.0.0-aarch64.dmg",
      "PXM-AI-1.0.0-arm64.apk",
    ]);
    const macos = downloads.find((item) => item.id === "macos");
    expect(macos?.file).toBe("PXM-AI-1.0.0-aarch64.dmg");
    expect(macos?.url).toBe("https://github.com/saidpxm/pxm-ai/releases/download/v1.0.0/PXM-AI-1.0.0-aarch64.dmg");
  });

  it("returns the current manifest when the release host serves a valid one", async () => {
    const fetch = async () => jsonResponse(RELEASE_MANIFEST);
    const { app } = makeApp({}, { fetch: fetch as unknown as typeof globalThis.fetch });
    const res = await app.request("http://localhost/v1/releases/latest");
    const body = await responseJson(res);
    const data = body.data as { manifestStatus: string; manifest: { artifacts: unknown[] } };
    expect(data.manifestStatus).toBe("available");
    expect(data.manifest.artifacts).toHaveLength(4);
  });

  it("refuses a manifest whose artifact file name does not match the documented release name", async () => {
    const tampered = {
      ...RELEASE_MANIFEST,
      artifacts: [{ ...RELEASE_MANIFEST.artifacts[0], file: "evil.exe" }],
    };
    const fetch = async () => jsonResponse(tampered);
    const { app } = makeApp({}, { fetch: fetch as unknown as typeof globalThis.fetch });
    const res = await app.request("http://localhost/v1/releases/latest");
    const body = await responseJson(res);
    const data = body.data as { manifestStatus: string; manifest: unknown };
    expect(data.manifestStatus).toBe("unavailable");
    expect(data.manifest).toBeNull();
  });

  it("keeps serving metadata when the manifest host fails", async () => {
    const { app } = makeApp({}, { fetch: failingFetch() });
    const res = await app.request("http://localhost/v1/releases/latest");
    expect(res.status).toBe(200);
    const body = await responseJson(res);
    expect((body.data as { manifestStatus: string }).manifestStatus).toBe("unavailable");
  });
});

describe("CORS allowlist", () => {
  it("answers allowed preflights without credentials", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/telemetry/download", {
      method: "OPTIONS",
      headers: {
        origin: ALLOWED,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(ALLOWED);
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
    expect(res.headers.get("access-control-allow-headers")).toContain("Content-Type");
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    expect(res.headers.get("vary")).toBe("Origin");
  });

  it.each([
    "https://evil.example",
    "https://pxm.example.evil.example",
    "https://pxm.example/",
    "http://pxm.example",
    "null",
  ])("rejects preflight from %s", async (origin) => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/chat", {
      method: "OPTIONS",
      headers: { origin, "access-control-request-method": "POST" },
    });
    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const body = await responseJson(res);
    expect((body.error as { code: string }).code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it("rejects a preflight with no origin", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/chat", {
      method: "OPTIONS",
      headers: { "access-control-request-method": "POST" },
    });
    expect(res.status).toBe(403);
  });

  it("omits CORS headers on actual requests from unknown origins", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/health", {
      headers: { origin: "https://evil.example" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("vary")).toBeNull();
  });

  it("never reflects an origin that only prefix-matches the allowlist", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/health", {
      headers: { origin: "https://pxm.example.attacker.test" },
    });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("telemetry validation and limits", () => {
  it("accepts a strict telemetry payload", async () => {
    const { app } = makeApp();
    const res = await post(app, "/v1/telemetry/download", VALID_TELEMETRY);
    expect(res.status).toBe(202);
    const body = await responseJson(res);
    expect(body.data).toEqual({ accepted: true, artifact: "windows" });
  });

  it("rejects unknown fields without echoing attacker input", async () => {
    const marker = "PXM-INJECTION-MARKER-9f3a";
    const { app } = makeApp();
    const res = await post(app, "/v1/telemetry/download", { ...VALID_TELEMETRY, extra: marker });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).not.toContain(marker);
    const body = JSON.parse(text) as { error: { code: string; fields: string[] } };
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.fields).toContain("(root)");
  });

  it.each([
    "<script>alert(1)</script>",
    "windows'; DROP TABLE downloads;--",
    "../../etc/passwd",
    "windows\u0000",
    "$(id)",
    "{{7*7}}",
  ])("rejects injection-shaped artifact value %s", async (artifact) => {
    const { app } = makeApp();
    const res = await post(app, "/v1/telemetry/download", { ...VALID_TELEMETRY, artifact });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).not.toContain("DROP TABLE");
    expect(text).not.toContain("<script>");
    expect(text).not.toContain("/etc/passwd");
    expect(text).not.toContain("$(id)");
  });

  it("rejects a wrong version", async () => {
    const { app } = makeApp();
    const res = await post(app, "/v1/telemetry/download", { ...VALID_TELEMETRY, version: "2.0.0" });
    expect(res.status).toBe(400);
  });

  it("returns INVALID_JSON for malformed or empty bodies", async () => {
    const { app } = makeApp();
    const malformed = await post(app, "/v1/telemetry/download", "{not json");
    expect(malformed.status).toBe(400);
    expect(((await responseJson(malformed)).error as { code: string }).code).toBe("INVALID_JSON");

    const empty = await post(app, "/v1/telemetry/download", "");
    expect(empty.status).toBe(400);
    expect(((await responseJson(empty)).error as { code: string }).code).toBe("INVALID_JSON");
  });

  it("requires application/json", async () => {
    const { app } = makeApp();
    const res = await post(app, "/v1/telemetry/download", VALID_TELEMETRY, { "content-type": "text/plain" });
    expect(res.status).toBe(415);
    expect(((await responseJson(res)).error as { code: string }).code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("rejects oversized telemetry bodies", async () => {
    const { app } = makeApp();
    const res = await post(app, "/v1/telemetry/download", {
      ...VALID_TELEMETRY,
      pad: "x".repeat(5000),
    });
    expect(res.status).toBe(413);
    expect(((await responseJson(res)).error as { code: string }).code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("rejects oversized chat bodies before reading them", async () => {
    const { app } = makeApp();
    const res = await post(app, "/v1/chat", { pad: "x".repeat(120 * 1024) });
    expect(res.status).toBe(413);
  });
});

describe("per-IP rate limiting", () => {
  it("returns 429 after the telemetry budget and resets after the window", async () => {
    let clock = 1_000_000;
    const { app } = makeApp(
      { TELEMETRY_RATE_MAX: "2", RATE_LIMIT_WINDOW_MS: "60000" },
      { now: () => clock },
    );
    expect((await post(app, "/v1/telemetry/download", VALID_TELEMETRY)).status).toBe(202);
    const second = await post(app, "/v1/telemetry/download", VALID_TELEMETRY);
    expect(second.status).toBe(202);
    expect(second.headers.get("ratelimit-remaining")).toBe("0");

    const third = await post(app, "/v1/telemetry/download", VALID_TELEMETRY);
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBe("60");
    expect(third.headers.get("ratelimit-limit")).toBe("2");
    const body = await responseJson(third);
    expect((body.error as { code: string }).code).toBe("RATE_LIMITED");

    clock += 60_001;
    expect((await post(app, "/v1/telemetry/download", VALID_TELEMETRY)).status).toBe(202);
  });

  it("applies the global budget to every /v1 route", async () => {
    let clock = 5_000;
    const { app } = makeApp(
      { RATE_LIMIT_MAX: "3", RATE_LIMIT_WINDOW_MS: "60000", TELEMETRY_RATE_MAX: "100" },
      { now: () => clock },
    );
    for (let i = 0; i < 3; i += 1) {
      expect((await app.request("http://localhost/v1/health")).status).toBe(200);
    }
    const blocked = await app.request("http://localhost/v1/model");
    expect(blocked.status).toBe(429);
    clock += 60_001;
    expect((await app.request("http://localhost/v1/health")).status).toBe(200);
  });
});

describe("HTTPS enforcement", () => {
  const tlsEnv = { ENFORCE_HTTPS: "true", TRUST_PROXY: "true" };

  it("rejects plain HTTP for public clients but allows private-network health probes", async () => {
    const { app } = makeApp(tlsEnv);
    const publicHealth = await app.request("http://localhost/v1/health", {
      headers: { "x-forwarded-for": "203.0.113.10", "x-forwarded-proto": "http" },
    });
    expect(publicHealth.status).toBe(403);
    expect(((await responseJson(publicHealth)).error as { code: string }).code).toBe("TLS_REQUIRED");

    const privateHealth = await app.request("http://localhost/v1/health", {
      headers: { "x-forwarded-for": "10.1.2.3", "x-forwarded-proto": "http" },
    });
    expect(privateHealth.status).toBe(200);

    const privatePost = await post(app, "/v1/telemetry/download", VALID_TELEMETRY, {
      "x-forwarded-for": "10.1.2.3",
      "x-forwarded-proto": "http",
    });
    expect(privatePost.status).toBe(403);
  });

  it("accepts HTTPS forwarded by the trusted proxy and emits HSTS", async () => {
    const { app } = makeApp(tlsEnv);
    const res = await app.request("http://localhost/v1/model", {
      headers: { "x-forwarded-for": "203.0.113.10", "x-forwarded-proto": "https" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("strict-transport-security")).toBe("max-age=63072000; includeSubDomains");
  });

  it("ignores spoofed forwarding headers when the proxy is untrusted", async () => {
    const { app } = makeApp({ ENFORCE_HTTPS: "true", TRUST_PROXY: "false" });
    const res = await app.request("http://localhost/v1/model", {
      headers: { "x-forwarded-for": "10.1.2.3", "x-forwarded-proto": "https" },
    });
    expect(res.status).toBe(403);
  });

  it("does not emit HSTS on plain HTTP when enforcement is off", async () => {
    const { app } = makeApp({ ENFORCE_HTTPS: "false", TRUST_PROXY: "false" });
    const res = await app.request("http://localhost/v1/health", {
      headers: { "x-forwarded-proto": "https" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("strict-transport-security")).toBeNull();
  });
});

describe("error envelope and information leakage", () => {
  it("returns a uniform envelope with a request id for unknown routes", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/does-not-exist");
    expect(res.status).toBe(404);
    const text = await res.text();
    const body = JSON.parse(text) as { error: { code: string; message: string }; meta: { requestId: string } };
    expect(body.error).toEqual({ code: "NOT_FOUND", message: "Resource not found." });
    expect(body.meta.requestId).toBe(res.headers.get("x-request-id"));
    for (const forbidden of ["stack", "node_modules", "/home/", "file://", "Error:", "at "]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it("answers unsupported methods with the same envelope and no allow-list hints", async () => {
    const { app } = makeApp();
    const res = await app.request("http://localhost/v1/health", { method: "PUT" });
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(JSON.parse(text).error).toEqual({ code: "NOT_FOUND", message: "Resource not found." });
    expect(text).not.toContain("GET");
    expect(res.headers.get("allow")).toBeNull();
  });

  it("isolates rate-limit buckets per forwarded client IP when the proxy is trusted", async () => {
    const { app } = makeApp(
      { RATE_LIMIT_MAX: "2", TRUST_PROXY: "true", TELEMETRY_RATE_MAX: "100" },
      { now: () => 10_000 },
    );
    const call = (ip: string) =>
      app.request("http://localhost/v1/health", { headers: { "x-forwarded-for": ip } });
    expect((await call("203.0.113.1, 198.51.100.10")).status).toBe(200);
    expect((await call("203.0.113.1, 198.51.100.10")).status).toBe(200);
    expect((await call("203.0.113.1, 198.51.100.10")).status).toBe(429);
    // A different right-most address (appended by the trusted proxy) gets its own budget.
    expect((await call("198.51.100.11")).status).toBe(200);
    expect((await call("198.51.100.12")).status).toBe(200);
  });
});
