import { describe, expect, it, vi } from "vitest";
import { TEST_BASE_ENV, loadConfig } from "../src/config.js";
import { createLogger, redact } from "../src/logger.js";
import { clientIp, isPrivateAddress } from "../src/security.js";

describe("configuration validation", () => {
  it("parses a valid development configuration", () => {
    const config = loadConfig({
      NODE_ENV: "development",
      CORS_ORIGINS: "http://localhost:5173, https://pxm.example",
      PORT: "9000",
    });
    expect(config.port).toBe(9000);
    expect(config.corsOrigins).toEqual(["http://localhost:5173", "https://pxm.example"]);
    expect(config.enforceHttps).toBe(false);
    expect(config.remoteChatEnabled).toBe(false);
  });

  it("enforces HTTPS by default in production", () => {
    const config = loadConfig({ NODE_ENV: "production", CORS_ORIGINS: "https://pxm.example" });
    expect(config.enforceHttps).toBe(true);
  });

  it("rejects wildcard, non-HTTPS, credentialed and path-bearing CORS origins", () => {
    for (const origin of [
      "*",
      "https://*.pxm.example",
      "http://pxm.example",
      "https://user:pass@pxm.example",
      "https://pxm.example/path",
      "https://pxm.example?x=1",
      "not-a-url",
    ]) {
      expect(() => loadConfig({ NODE_ENV: "production", CORS_ORIGINS: origin })).toThrow();
    }
  });

  it("never echoes invalid secret material in configuration errors", () => {
    let message = "";
    try {
      loadConfig({
        NODE_ENV: "production",
        CORS_ORIGINS: "https://pxm.example",
        REMOTE_CHAT_ENABLED: "true",
        REMOTE_CHAT_TOKEN_SHA256: "plaintext-token-should-not-appear",
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("REMOTE_CHAT_TOKEN_SHA256");
    expect(message).not.toContain("plaintext-token-should-not-appear");
  });

  it("requires a token digest before enabling remote chat", () => {
    expect(() =>
      loadConfig({ NODE_ENV: "production", CORS_ORIGINS: "https://pxm.example", REMOTE_CHAT_ENABLED: "true" }),
    ).toThrow(/REMOTE_CHAT_TOKEN_SHA256/);
  });

  it("requires explicit CORS origins for production remote chat", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        CORS_ORIGINS: "",
        REMOTE_CHAT_ENABLED: "true",
        REMOTE_CHAT_TOKEN_SHA256: "a".repeat(64),
      }),
    ).toThrow(/CORS_ORIGINS/);
  });

  it("rejects plain HTTP upstreams and release hosts outside loopback", () => {
    expect(() => loadConfig({ ...TEST_BASE_ENV, NODE_ENV: "production", UPSTREAM_URL: "http://10.0.0.5:11434" })).toThrow();
    expect(() => loadConfig({ ...TEST_BASE_ENV, NODE_ENV: "production", RELEASES_BASE_URL: "http://example.com/releases" })).toThrow();
    expect(() => loadConfig({ ...TEST_BASE_ENV, NODE_ENV: "production", UPSTREAM_URL: "http://user:pass@127.0.0.1:11434" })).toThrow();
    expect(() => loadConfig({ ...TEST_BASE_ENV, NODE_ENV: "production", UPSTREAM_URL: "https://example.com/some/path" })).toThrow();
  });

  it("rejects out-of-range numeric settings without echoing them", () => {
    expect(() => loadConfig({ ...TEST_BASE_ENV, PORT: "99999" })).toThrow(/PORT/);
    expect(() => loadConfig({ ...TEST_BASE_ENV, UPSTREAM_CONCURRENCY: "0" })).toThrow(/UPSTREAM_CONCURRENCY/);
  });
});

describe("log redaction", () => {
  it("redacts sensitive keys at every depth and truncates long strings", () => {
    const redacted = redact({
      authorization: "Bearer secret",
      prompt: "private prompt",
      nested: {
        token: "abc",
        body: { content: "x" },
        keep: "visible",
        long: "z".repeat(500),
      },
    });
    expect(redacted.authorization).toBe("[REDACTED]");
    expect(redacted.prompt).toBe("[REDACTED]");
    const nested = redacted.nested as Record<string, unknown>;
    expect(nested.token).toBe("[REDACTED]");
    expect(nested.body).toBe("[REDACTED]");
    expect(nested.keep).toBe("visible");
    expect(String(nested.long).length).toBeLessThanOrEqual(201);
  });

  it("writes structured JSON without secret values", () => {
    const writes: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    });
    try {
      const logger = createLogger();
      logger.info("probe", { authorization: "Bearer super-secret", messages: [{ role: "user", content: "hi" }] });
    } finally {
      spy.mockRestore();
    }
    const output = writes.join("");
    expect(output).toContain('"msg":"probe"');
    expect(output).toContain("[REDACTED]");
    expect(output).not.toContain("super-secret");
    expect(output).not.toContain('"content"');
  });

  it("silences output when quiet is requested", () => {
    const spy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      createLogger({ quiet: true }).info("nothing");
    } finally {
      spy.mockRestore();
    }
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("client address handling", () => {
  const config = { ...loadConfig({ ...TEST_BASE_ENV, TRUST_PROXY: "true" }) };
  const fakeContext = (headers: Record<string, string>) =>
    ({ req: { header: (name: string) => headers[name.toLowerCase()] } }) as never;

  it("extracts only IP-shaped forwarded values and selects the trusted hop", () => {
    expect(clientIp(fakeContext({ "x-forwarded-for": "1.2.3.4, 203.0.113.9" }), config)).toBe("203.0.113.9");
    expect(clientIp(fakeContext({ "x-forwarded-for": "garbage<script>, 198.51.100.7" }), config)).toBe("198.51.100.7");
    expect(clientIp(fakeContext({ "x-forwarded-for": "not-an-ip" }), config)).toBe("unknown");
    expect(clientIp(fakeContext({ "x-forwarded-for": "[2001:db8::1]:443" }), config)).toBe("2001:db8::1");
  });

  it("ignores forwarding headers when the proxy is untrusted", () => {
    const untrusted = loadConfig({ ...TEST_BASE_ENV, TRUST_PROXY: "false" });
    expect(clientIp(fakeContext({ "x-forwarded-for": "1.2.3.4" }), untrusted)).toBe("unknown");
  });

  it("classifies private and public addresses", () => {
    for (const ip of ["127.0.0.1", "10.0.0.8", "172.16.4.2", "172.31.255.1", "192.168.1.20", "::1", "::ffff:127.0.0.1", "fd00::1"]) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    for (const ip of ["8.8.8.8", "203.0.113.9", "172.32.0.1", "2001:db8::1", "unknown", ""]) {
      expect(isPrivateAddress(ip)).toBe(false);
    }
  });
});
