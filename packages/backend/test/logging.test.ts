import { describe, expect, it } from "vitest";
import { MODEL } from "@pxm/model-meta";
import type { Logger } from "../src/logger.js";
import { TOKEN_HASH, makeApp, post, responseJson } from "./helpers.js";

const CHAT_ENV = {
  REMOTE_CHAT_ENABLED: "true",
  REMOTE_CHAT_TOKEN_SHA256: TOKEN_HASH,
};

function captureLogger() {
  const entries: Array<{ message: string; fields: Record<string, unknown> }> = [];
  const logger: Logger = {
    info: (message, fields = {}) => entries.push({ message, fields }),
    warn: (message, fields = {}) => entries.push({ message, fields }),
    error: (message, fields = {}) => entries.push({ message, fields }),
  };
  return { entries, logger };
}

describe("suspicious activity logging", () => {
  it("logs rejected bearer authentication without the supplied token", async () => {
    const { entries, logger } = captureLogger();
    const { app } = makeApp(CHAT_ENV, { logger });
    const supplied = "WRONG-TOKEN-MARKER-91";
    const res = await post(
      app,
      "/v1/chat",
      { messages: [{ role: "user", content: "PRIVATE-PROMPT-MARKER" }] },
      { authorization: `Bearer ${supplied}` },
    );
    expect(res.status).toBe(401);
    const body = await responseJson(res);
    const requestId = (body.meta as { requestId: string }).requestId;
    const log = entries.find((entry) => entry.message === "request_rejected");
    expect(log?.fields).toMatchObject({
      requestId,
      code: "UNAUTHORIZED",
      status: 401,
      method: "POST",
      path: "/v1/chat",
    });
    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain(supplied);
    expect(serialized).not.toContain("PRIVATE-PROMPT-MARKER");
  });

  it("logs rejected CORS preflights without echoing the hostile origin", async () => {
    const { entries, logger } = captureLogger();
    const { app } = makeApp({}, { logger });
    const res = await app.request("http://localhost/v1/chat", {
      method: "OPTIONS",
      headers: {
        origin: "https://hostile-origin.example",
        "access-control-request-method": "POST",
      },
    });
    expect(res.status).toBe(403);
    const log = entries.find((entry) => entry.message === "request_rejected");
    expect(log?.fields).toMatchObject({ code: "ORIGIN_NOT_ALLOWED", status: 403, hasOrigin: true });
    expect(JSON.stringify(entries)).not.toContain("hostile-origin.example");
  });

  it("logs TLS enforcement rejections", async () => {
    const { entries, logger } = captureLogger();
    const { app } = makeApp(
      { ENFORCE_HTTPS: "true", TRUST_PROXY: "true" },
      { logger },
    );
    const res = await app.request("http://localhost/v1/model", {
      headers: { "x-forwarded-for": "203.0.113.10", "x-forwarded-proto": "http" },
    });
    expect(res.status).toBe(403);
    const log = entries.find((entry) => entry.message === "request_rejected");
    expect(log?.fields).toMatchObject({ code: "TLS_REQUIRED", status: 403, path: "/v1/model" });
  });

  it("logs validation failures without request values", async () => {
    const { entries, logger } = captureLogger();
    const { app } = makeApp({}, { logger });
    const res = await post(app, "/v1/telemetry/download", {
      artifact: "windows",
      version: MODEL.version,
      source: "web",
      unexpected: "SENSITIVE-VALUE-MARKER",
    });
    expect(res.status).toBe(400);
    const log = entries.find((entry) => entry.message === "request_rejected");
    expect(log?.fields).toMatchObject({ code: "VALIDATION_ERROR", status: 400 });
    expect(JSON.stringify(entries)).not.toContain("SENSITIVE-VALUE-MARKER");
  });
});
