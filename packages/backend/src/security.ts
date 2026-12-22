import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppConfig } from "./config.js";
import { ApiError } from "./errors.js";
import { fingerprint, type Logger } from "./logger.js";

export type AppEnv = { Variables: { requestId: string } };

export interface RateLimitDeps {
  now: () => number;
}

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^[0-9a-fA-F:]{2,45}$/;

function normalizeIp(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;
  // Strip brackets from bracketed IPv6 and a trailing IPv4 :port.
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end === -1) return null;
    value = value.slice(1, end);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(value)) {
    value = value.slice(0, value.lastIndexOf(":"));
  }
  value = value.toLowerCase();
  if (value.startsWith("::ffff:")) value = value.slice(7);
  if (IPV4.test(value) || IPV6.test(value)) return value;
  return null;
}

function socketAddress(c: Context<AppEnv>): string | null {
  try {
    return normalizeIp(getConnInfo(c).remote.address);
  } catch {
    return null;
  }
}

/**
 * Resolves the client address. Forwarded headers are honoured only when the
 * operator explicitly sets TRUST_PROXY and picks the entry appended by the
 * trusted proxy chain. Otherwise the socket address is used.
 */
export function clientIp(c: Context<AppEnv>, config: AppConfig): string {
  if (config.trustProxy) {
    const forwarded = c.req.header("x-forwarded-for");
    if (forwarded) {
      const entries = forwarded
        .split(",")
        .map((entry) => normalizeIp(entry))
        .filter((entry): entry is string => entry !== null);
      const selected = entries[Math.max(0, entries.length - 1)];
      if (selected) return selected;
    }
  }
  return socketAddress(c) ?? "unknown";
}

export function isPrivateAddress(ip: string): boolean {
  const value = normalizeIp(ip);
  if (!value) return false;
  if (value === "::1" || value === "0:0:0:0:0:0:0:1") return true;
  if (IPV4.test(value)) {
    const [a, b] = value.split(".").map(Number) as [number, number, number, number];
    if (a === 127 || a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
  }
  return /^(?:f[cd]|fe80:|0:0:0:0:0:0:0:1)/.test(value);
}

/** Returns "https" only when the request actually arrived over TLS (directly or via a trusted proxy). */
export function requestProto(c: Context<AppEnv>, config: AppConfig): string {
  if (config.trustProxy) {
    const header = c.req.header("x-forwarded-proto");
    if (header) {
      const first = header.split(",")[0]?.trim().toLowerCase();
      if (first === "https" || first === "http") return first;
    }
  }
  try {
    return new URL(c.req.url).protocol.replace(":", "").toLowerCase();
  } catch {
    return "http";
  }
}

const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "Cache-Control": "no-store",
};

/** Applies security headers, request id and CORS (when the origin is allowlisted). */
export function decorate(
  c: Context<AppEnv>,
  response: Response,
  config: AppConfig,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers = response.headers;
  for (const [name, value] of Object.entries(BASE_HEADERS)) headers.set(name, value);
  headers.set("X-Request-Id", c.get("requestId") ?? "unknown");
  if (requestProto(c, config) === "https") {
    headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }
  const origin = c.req.header("origin");
  if (origin && config.corsOrigins.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.append("Vary", "Origin");
  }
  for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  return response;
}

export function ok(
  c: Context<AppEnv>,
  config: AppConfig,
  data: unknown,
  status: ContentfulStatusCode = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  const body = { data, meta: { requestId: c.get("requestId") ?? "unknown" } };
  return decorate(c, c.json(body, status), config, extraHeaders);
}

export function errorResponse(
  c: Context<AppEnv>,
  config: AppConfig,
  error: ApiError,
  extraHeaders: Record<string, string> = {},
): Response {
  const requestId = c.get("requestId") ?? "unknown";
  const errorBody: { code: string; message: string; fields?: string[] } = {
    code: error.code,
    message: error.message,
  };
  if (error.fields && error.fields.length > 0) errorBody.fields = error.fields;
  return decorate(
    c,
    c.json({ error: errorBody, meta: { requestId } }, error.status),
    config,
    { ...error.headers, ...extraHeaders },
  );
}

const SALT = randomBytes(32);

/**
 * Per-IP fixed-window limiter. The raw IP never leaves the request: buckets are
 * keyed by a salted SHA-256 fingerprint and are dropped when the window resets.
 */
export function createRateLimiter(
  config: AppConfig,
  deps: RateLimitDeps,
  options: { name: string; limit: number; windowMs?: number; logger?: Logger },
): MiddlewareHandler<AppEnv> {
  const windowMs = options.windowMs ?? config.rateLimit.windowMs;
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function sweep(now: number): void {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return async (c, next) => {
    const now = deps.now();
    if (buckets.size > 20_000) sweep(now);
    const key = fingerprint(clientIp(c, config), SALT.toString("hex"));
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    const remaining = Math.max(0, options.limit - bucket.count);
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    const rateHeaders: Record<string, string> = {
      "RateLimit-Limit": String(options.limit),
      "RateLimit-Remaining": String(remaining),
      "RateLimit-Reset": String(retryAfter),
    };

    if (bucket.count > options.limit) {
      options.logger?.warn("rate_limited", { limiter: options.name, requestId: c.get("requestId") });
      return errorResponse(
        c,
        config,
        new ApiError("RATE_LIMITED", { headers: { "Retry-After": String(retryAfter) } }),
        rateHeaders,
      );
    }

    await next();
    // A stricter route-level limiter may have already set these; keep its values.
    for (const [name, value] of Object.entries(rateHeaders)) {
      if (!c.res.headers.has(name)) c.res.headers.set(name, value);
    }
  };
}

/** Constant-time bearer check against the configured SHA-256 digest; the raw token is never stored. */
export function isAuthorized(c: Context<AppEnv>, config: AppConfig): boolean {
  const header = c.req.header("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9._~+/-]{1,512})$/.exec(header);
  const provided = match?.[1] ?? "";
  const digest = createHash("sha256").update(provided, "utf8").digest();
  const expected = Buffer.from(config.remoteChatTokenSha256 ?? "", "hex");
  if (expected.length !== digest.length) {
    timingSafeEqual(digest, digest);
    return false;
  }
  return timingSafeEqual(digest, expected) && match !== null;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
