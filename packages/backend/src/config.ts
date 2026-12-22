import { DEFAULT_RELEASES_BASE_URL, LIMITS, RELEASE_FILES } from "@pxm/model-meta";
import { z } from "zod";

/**
 * Environment-driven configuration. Every value is validated at boot and the
 * process refuses to start on an unsafe or malformed configuration.
 * Secrets are represented only by their SHA-256 digest after loading.
 */

const boolValue = z.enum(["true", "false"]);
const bool = boolValue.default("false").transform((value) => value === "true");
const optionalBool = boolValue.transform((value) => value === "true").optional();
const port = z.coerce.number().int().min(1).max(65535);
const positiveInt = (max: number) => z.coerce.number().int().min(1).max(max);

const RawEnv = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("production"),
  HOST: z.string().min(1).max(255).default("127.0.0.1"),
  PORT: port.default(8787),
  TRUST_PROXY: bool,
  ENFORCE_HTTPS: optionalBool,
  CORS_ORIGINS: z.string().max(4096).default(""),
  RATE_LIMIT_WINDOW_MS: positiveInt(3_600_000).default(60_000),
  RATE_LIMIT_MAX: positiveInt(10_000).default(120),
  TELEMETRY_RATE_MAX: positiveInt(10_000).default(30),
  CHAT_RATE_MAX: positiveInt(10_000).default(20),
  REMOTE_CHAT_ENABLED: bool,
  REMOTE_CHAT_TOKEN_SHA256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  UPSTREAM_URL: z.string().max(512).default("http://127.0.0.1:11434"),
  UPSTREAM_TIMEOUT_MS: positiveInt(120_000).default(60_000),
  UPSTREAM_MAX_RESPONSE_BYTES: positiveInt(4 * 1024 * 1024).default(512 * 1024),
  UPSTREAM_CONCURRENCY: positiveInt(64).default(4),
  RELEASES_BASE_URL: z.string().max(512).default(DEFAULT_RELEASES_BASE_URL),
  RELEASES_MANIFEST_TIMEOUT_MS: positiveInt(30_000).default(5_000),
});

export type NodeEnv = "development" | "test" | "production";

export interface AppConfig {
  nodeEnv: NodeEnv;
  host: string;
  port: number;
  trustProxy: boolean;
  enforceHttps: boolean;
  corsOrigins: readonly string[];
  rateLimit: { windowMs: number; max: number };
  telemetryRateMax: number;
  chatRateMax: number;
  remoteChatEnabled: boolean;
  remoteChatTokenSha256: string | null;
  upstreamUrl: string;
  upstreamTimeoutMs: number;
  upstreamMaxResponseBytes: number;
  upstreamConcurrency: number;
  releasesBaseUrl: string;
  releasesManifestUrl: string;
  releasesManifestTimeoutMs: number;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function parseUrl(value: string, field: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new Error(`Invalid configuration: ${field} must be a URL`);
  }
}

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname);
}

/** Exact-origin parser: rejects paths, queries, fragments, credentials and non-HTTPS origins. */
export function parseOriginList(raw: string, allowLoopbackHttp: boolean): string[] {
  const origins: string[] = [];
  for (const part of raw.split(",")) {
    const value = part.trim();
    if (!value) continue;
    if (value === "*") throw new Error("Invalid configuration: wildcard CORS origins are not allowed");
    const url = parseUrl(value, "CORS_ORIGINS");
    if (url.username || url.password) throw new Error("Invalid configuration: CORS origins must not contain credentials");
    if (url.hostname.includes("*")) throw new Error("Invalid configuration: CORS origins must be exact hosts");
    if (url.origin !== value) {
      throw new Error("Invalid configuration: CORS_ORIGINS entries must be exact origins (scheme://host[:port])");
    }
    if (url.protocol !== "https:") {
      if (url.protocol !== "http:" || !(allowLoopbackHttp && isLoopbackHost(url.hostname))) {
        throw new Error("Invalid configuration: CORS origins must use https");
      }
    }
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }
  return origins;
}

function parseBaseUrl(value: string, allowLoopbackHttp: boolean): string {
  const url = parseUrl(value.replace(/\/+$/, ""), "RELEASES_BASE_URL");
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid configuration: RELEASES_BASE_URL must be a plain base URL");
  }
  if (url.protocol !== "https:") {
    if (!(url.protocol === "http:" && allowLoopbackHttp && isLoopbackHost(url.hostname))) {
      throw new Error("Invalid configuration: RELEASES_BASE_URL must use https");
    }
  }
  if (url.pathname.includes("..")) throw new Error("Invalid configuration: RELEASES_BASE_URL has an invalid path");
  return url.toString().replace(/\/+$/, "");
}

function parseUpstream(value: string, allowLoopbackHttp: boolean): string {
  const url = parseUrl(value.replace(/\/+$/, ""), "UPSTREAM_URL");
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid configuration: UPSTREAM_URL must be a plain base URL without credentials");
  }
  if (url.protocol !== "https:") {
    if (!(url.protocol === "http:" && allowLoopbackHttp && isLoopbackHost(url.hostname))) {
      throw new Error("Invalid configuration: UPSTREAM_URL must use https or loopback http");
    }
  }
  if (url.pathname !== "" && url.pathname !== "/") {
    throw new Error("Invalid configuration: UPSTREAM_URL must not include a path");
  }
  return url.origin;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = RawEnv.safeParse(env);
  if (!parsed.success) {
    const paths = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || "env"))];
    throw new Error(`Invalid configuration: ${paths.join(", ")}`);
  }
  const raw = parsed.data;
  const isProduction = raw.NODE_ENV === "production";
  const allowLoopbackHttp = !isProduction;
  const enforceHttps = raw.ENFORCE_HTTPS ?? isProduction;

  const corsOrigins = parseOriginList(raw.CORS_ORIGINS, allowLoopbackHttp);
  const releasesBaseUrl = parseBaseUrl(raw.RELEASES_BASE_URL, allowLoopbackHttp);
  // Loopback HTTP is acceptable for the local model host even in production;
  // any non-loopback upstream must be HTTPS.
  const upstreamUrl = parseUpstream(raw.UPSTREAM_URL, true);

  const remoteChatEnabled = raw.REMOTE_CHAT_ENABLED;
  if (remoteChatEnabled && !raw.REMOTE_CHAT_TOKEN_SHA256) {
    throw new Error("Invalid configuration: REMOTE_CHAT_TOKEN_SHA256 is required when REMOTE_CHAT_ENABLED=true");
  }
  if (isProduction && remoteChatEnabled && !raw.CORS_ORIGINS.trim()) {
    throw new Error("Invalid configuration: CORS_ORIGINS is required in production");
  }

  return {
    nodeEnv: raw.NODE_ENV,
    host: raw.HOST,
    port: raw.PORT,
    trustProxy: raw.TRUST_PROXY,
    enforceHttps,
    corsOrigins,
    rateLimit: { windowMs: raw.RATE_LIMIT_WINDOW_MS, max: raw.RATE_LIMIT_MAX },
    telemetryRateMax: raw.TELEMETRY_RATE_MAX,
    chatRateMax: raw.CHAT_RATE_MAX,
    remoteChatEnabled,
    remoteChatTokenSha256: raw.REMOTE_CHAT_TOKEN_SHA256 ?? null,
    upstreamUrl,
    upstreamTimeoutMs: raw.UPSTREAM_TIMEOUT_MS,
    upstreamMaxResponseBytes: raw.UPSTREAM_MAX_RESPONSE_BYTES,
    upstreamConcurrency: raw.UPSTREAM_CONCURRENCY,
    releasesBaseUrl,
    releasesManifestUrl: `${releasesBaseUrl}/${RELEASE_FILES.manifest}`,
    releasesManifestTimeoutMs: raw.RELEASES_MANIFEST_TIMEOUT_MS,
  };
}

/** Sensible defaults for tests and local runs; never uses secrets. */
export const TEST_BASE_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  CORS_ORIGINS: "https://pxm.example,https://app.pxm.example",
  RATE_LIMIT_WINDOW_MS: "60000",
  RATE_LIMIT_MAX: "500",
  TELEMETRY_RATE_MAX: "500",
  CHAT_RATE_MAX: "500",
  ENFORCE_HTTPS: "false",
  RELEASES_BASE_URL: "https://github.com/saidpxm/pxm-ai/releases/download/v1.0.0",
  RELEASES_MANIFEST_TIMEOUT_MS: String(LIMITS.manifestTimeoutMs),
};
