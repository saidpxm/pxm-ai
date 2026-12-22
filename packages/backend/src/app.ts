import { randomUUID } from "node:crypto";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import {
  DOWNLOADS,
  GGUF,
  MODEL,
  MODEL_SYSTEM_PROMPT,
  RELEASE_FILES,
  ReleaseManifestSchema,
  SAMPLING_DEFAULTS,
  expectedArtifactFile,
  type ReleaseManifest,
} from "@pxm/model-meta";
import type { z } from "zod";
import type { AppConfig } from "./config.js";
import { ApiError, fieldPaths } from "./errors.js";
import { createLogger, type Logger } from "./logger.js";
import {
  ChatOptionsSchema,
  ChatRequestSchema,
  DEFAULT_CHAT_OPTIONS,
  EmptyQuerySchema,
  TelemetrySchema,
  UpstreamChatResponseSchema,
} from "./schemas.js";
import {
  clientIp,
  createRateLimiter,
  errorResponse,
  isAuthorized,
  isPrivateAddress,
  ok,
  requestProto,
  type AppEnv,
} from "./security.js";

const MAX_CHAT_BYTES = 96 * 1024;
const MAX_TELEMETRY_BYTES = 4 * 1024;
const MAX_UPSTREAM_CHARS = 64_000;
const MANIFEST_CACHE_MS = 60_000;
const MANIFEST_FAILURE_CACHE_MS = 15_000;

export interface AppDeps {
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  logger?: Logger;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("response-too-large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function decodeJson(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
}

export function createApp(config: AppConfig, deps: AppDeps = {}): Hono<AppEnv> {
  const doFetch: FetchLike = deps.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const now = deps.now ?? (() => Date.now());
  const logger = deps.logger ?? createLogger({ quiet: config.nodeEnv === "test" });

  const app = new Hono<AppEnv>();

  function rejectionFields(c: Context<AppEnv>, code: string, status: number) {
    let path = "";
    try {
      path = new URL(c.req.url).pathname.slice(0, 160);
    } catch {
      path = "";
    }
    return {
      requestId: c.get("requestId") ?? "unknown",
      code,
      status,
      method: c.req.method,
      path,
    };
  }

  // -------------------------------------------------------------------------
  // Cross-cutting middleware
  // -------------------------------------------------------------------------

  app.use("*", async (c, next) => {
    c.set("requestId", randomUUID());
    await next();
  });

  // HTTPS enforcement. Plain HTTP is rejected except private-network health probes.
  app.use("*", async (c, next) => {
    if (!config.enforceHttps) return next();
    if (requestProto(c, config) === "https") return next();
    const path = new URL(c.req.url).pathname;
    if (c.req.method === "GET" && path === "/v1/health" && isPrivateAddress(clientIp(c, config))) {
      return next();
    }
    const error = new ApiError("TLS_REQUIRED");
    logger.warn("request_rejected", rejectionFields(c, error.code, error.status));
    return errorResponse(c, config, error);
  });

  // Exact-origin CORS. Preflights from unknown origins are rejected outright.
  app.use("*", async (c, next) => {
    const origin = c.req.header("origin");
    if (c.req.method === "OPTIONS") {
      if (!origin || !config.corsOrigins.includes(origin)) {
        const error = new ApiError("ORIGIN_NOT_ALLOWED");
        logger.warn("request_rejected", {
          ...rejectionFields(c, error.code, error.status),
          hasOrigin: Boolean(origin),
        });
        return errorResponse(c, config, error);
      }
      const preflight = new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Max-Age": "600",
        },
      });
      return decoratePreflight(c, preflight, config, origin);
    }
    await next();
  });

  app.use(
    "/v1/*",
    createRateLimiter(config, { now }, { name: "global", limit: config.rateLimit.max, logger }),
  );

  const telemetryLimiter = createRateLimiter(
    config,
    { now },
    { name: "telemetry", limit: config.telemetryRateMax, logger },
  );
  const chatLimiter = createRateLimiter(
    config,
    { now },
    { name: "chat", limit: config.chatRateMax, logger },
  );

  function requireJson(c: Context<AppEnv>): ApiError | null {
    const type = (c.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
    return type === "application/json" ? null : new ApiError("UNSUPPORTED_MEDIA_TYPE");
  }

  function requireNoQuery(c: Context<AppEnv>): void {
    const parsed = EmptyQuerySchema.safeParse(c.req.query());
    if (!parsed.success) {
      throw new ApiError("VALIDATION_ERROR", { fields: fieldPaths(parsed.error.issues) });
    }
  }

  async function parseBody<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.infer<S>> {
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      throw new ApiError("INVALID_JSON");
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError("VALIDATION_ERROR", { fields: fieldPaths(parsed.error.issues) });
    }
    return parsed.data;
  }

  const rejectOversized =
    (limit: number): MiddlewareHandler<AppEnv> =>
    (c, next) => {
      if (c.req.method !== "POST") return next();
      const contentLength = Number(c.req.header("content-length") ?? "0");
      if (Number.isFinite(contentLength) && contentLength > limit) {
        return Promise.resolve(errorResponse(c, config, new ApiError("PAYLOAD_TOO_LARGE")));
      }
      return next();
    };

  // -------------------------------------------------------------------------
  // Release manifest resolution
  // -------------------------------------------------------------------------

  let manifestCache: { manifest: ReleaseManifest | null; expiresAt: number } | null = null;

  async function resolveManifest(): Promise<ReleaseManifest | null> {
    const current = now();
    if (manifestCache && manifestCache.expiresAt > current) return manifestCache.manifest;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.releasesManifestTimeoutMs);
      let manifest: ReleaseManifest | null = null;
      try {
        const response = await doFetch(config.releasesManifestUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
          redirect: "error",
          signal: controller.signal,
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          throw new Error("manifest-status");
        }
        const bytes = await readCapped(response, 256 * 1024);
        const parsed = ReleaseManifestSchema.safeParse(decodeJson(bytes));
        if (!parsed.success) throw new Error("manifest-schema");
        const seen = new Set<string>();
        for (const artifact of parsed.data.artifacts) {
          if (seen.has(artifact.id)) throw new Error("manifest-duplicate");
          seen.add(artifact.id);
          if (artifact.file !== expectedArtifactFile(artifact.id)) throw new Error("manifest-file");
        }
        manifest = parsed.data;
      } finally {
        clearTimeout(timer);
      }
      manifestCache = { manifest, expiresAt: now() + MANIFEST_CACHE_MS };
      return manifest;
    } catch {
      logger.warn("release_manifest_unavailable", { requestId: "system" });
      manifestCache = { manifest: null, expiresAt: now() + MANIFEST_FAILURE_CACHE_MS };
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // Routes
  // -------------------------------------------------------------------------

  app.get("/v1/health", (c) => {
    requireNoQuery(c);
    return ok(c, config, {
      status: "ok",
      service: "pxm-backend",
      version: MODEL.version,
      time: new Date(now()).toISOString(),
    });
  });

  app.get("/v1/model", (c) => {
    requireNoQuery(c);
    return ok(c, config, {
      id: MODEL.id,
      name: MODEL.name,
      version: MODEL.version,
      parameters: MODEL.parameters,
      quantization: MODEL.quantization,
      context: MODEL.context,
      parentModel: MODEL.parentModel,
      file: MODEL.ggufFile,
      sourceUrl: GGUF.url,
      maxBytes: GGUF.maxBytes,
      systemPrompt: MODEL_SYSTEM_PROMPT,
      samplingDefaults: SAMPLING_DEFAULTS,
      hfModel: MODEL.hfModel,
    });
  });

  app.get("/v1/releases/latest", async (c) => {
    requireNoQuery(c);
    const manifest = await resolveManifest();
    return ok(c, config, {
      version: MODEL.version,
      channel: "stable",
      releasesBaseUrl: config.releasesBaseUrl,
      checksumsUrl: `${config.releasesBaseUrl}/${RELEASE_FILES.checksums}`,
      manifestUrl: config.releasesManifestUrl,
      manifestStatus: manifest ? "available" : "unavailable",
      manifest,
      downloads: DOWNLOADS.map((item) => ({
        id: item.id,
        os: item.os,
        name: item.name,
        file: item.file,
        format: item.format,
        arch: item.arch,
        url: `${config.releasesBaseUrl}/${item.file}`,
      })),
      model: {
        id: MODEL.id,
        file: MODEL.ggufFile,
        sourceUrl: GGUF.url,
        maxBytes: GGUF.maxBytes,
      },
    });
  });

  // In-memory aggregate only: no IP, no identifier and no request body is stored.
  const downloadCounts = new Map<string, number>();

  app.post(
    "/v1/telemetry/download",
    telemetryLimiter,
    rejectOversized(MAX_TELEMETRY_BYTES),
    bodyLimit({
      maxSize: MAX_TELEMETRY_BYTES,
      onError: (c) => errorResponse(c, config, new ApiError("PAYLOAD_TOO_LARGE")),
    }),
    async (c) => {
      const mediaError = requireJson(c);
      if (mediaError) throw mediaError;
      const payload = await parseBody(c, TelemetrySchema);
      downloadCounts.set(payload.artifact, (downloadCounts.get(payload.artifact) ?? 0) + 1);
      return ok(c, config, { accepted: true, artifact: payload.artifact }, 202);
    },
  );

  // Optional remote inference proxy. Disabled by default; when disabled it is indistinguishable from an unknown route.
  let inFlight = 0;

  app.post(
    "/v1/chat",
    chatLimiter,
    rejectOversized(MAX_CHAT_BYTES),
    bodyLimit({
      maxSize: MAX_CHAT_BYTES,
      onError: (c) => errorResponse(c, config, new ApiError("PAYLOAD_TOO_LARGE")),
    }),
    async (c) => {
      if (!config.remoteChatEnabled) throw new ApiError("NOT_FOUND");
      if (!isAuthorized(c, config)) {
        throw new ApiError("UNAUTHORIZED", { headers: { "WWW-Authenticate": "Bearer" } });
      }
      const mediaError = requireJson(c);
      if (mediaError) throw mediaError;
      const payload = await parseBody(c, ChatRequestSchema);
      const options = ChatOptionsSchema.parse({
        temperature: payload.temperature ?? DEFAULT_CHAT_OPTIONS.temperature,
        topP: payload.topP ?? DEFAULT_CHAT_OPTIONS.topP,
        maxTokens: payload.maxTokens ?? DEFAULT_CHAT_OPTIONS.maxTokens,
      });

      if (inFlight >= config.upstreamConcurrency) {
        throw new ApiError("BUSY", { headers: { "Retry-After": "2" } });
      }
      inFlight += 1;
      const started = now();
      try {
        const upstreamBody = {
          model: MODEL.id,
          messages: [
            { role: "system", content: payload.systemPrompt ?? MODEL_SYSTEM_PROMPT },
            ...payload.messages.map((message) => ({ role: message.role, content: message.content })),
          ],
          stream: false,
          think: false,
          options: {
            temperature: options.temperature,
            top_p: options.topP,
            num_predict: options.maxTokens,
            top_k: SAMPLING_DEFAULTS.topK,
          },
        };

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), config.upstreamTimeoutMs);
        let response: Response;
        try {
          response = await doFetch(`${config.upstreamUrl}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify(upstreamBody),
            redirect: "error",
            signal: controller.signal,
          });
        } catch {
          throw controller.signal.aborted ? new ApiError("UPSTREAM_TIMEOUT") : new ApiError("UPSTREAM_UNAVAILABLE");
        }

        let content: string;
        try {
          if (!response.ok) {
            await response.body?.cancel().catch(() => undefined);
            throw new ApiError("UPSTREAM_UNAVAILABLE");
          }
          const bytes = await readCapped(response, config.upstreamMaxResponseBytes);
          let decoded: unknown;
          try {
            decoded = decodeJson(bytes);
          } catch {
            throw new ApiError("UPSTREAM_UNAVAILABLE");
          }
          const parsed = UpstreamChatResponseSchema.safeParse(decoded);
          if (!parsed.success) throw new ApiError("UPSTREAM_UNAVAILABLE");
          content = parsed.data.message.content.trim();
          if (!content || content.length > MAX_UPSTREAM_CHARS) throw new ApiError("UPSTREAM_UNAVAILABLE");
        } catch (error) {
          if (error instanceof ApiError) throw error;
          throw controller.signal.aborted ? new ApiError("UPSTREAM_TIMEOUT") : new ApiError("UPSTREAM_UNAVAILABLE");
        } finally {
          clearTimeout(timer);
        }

        logger.info("remote_chat", {
          requestId: c.get("requestId"),
          messageCount: payload.messages.length,
          durationMs: now() - started,
        });
        return ok(c, config, { model: MODEL.id, content });
      } finally {
        inFlight -= 1;
      }
    },
  );

  // -------------------------------------------------------------------------
  // Fallbacks
  // -------------------------------------------------------------------------

  app.notFound((c) => errorResponse(c, config, new ApiError("NOT_FOUND")));

  app.onError((error, c) => {
    if (error instanceof ApiError) {
      if (error.status >= 400 && error.code !== "NOT_FOUND") {
        logger.warn("request_rejected", rejectionFields(c, error.code, error.status));
      }
      return errorResponse(c, config, error);
    }
    const requestId = c.get("requestId");
    if (error instanceof HTTPException) {
      logger.warn("http_exception", { requestId, status: error.status });
      if (error.status === 400) return errorResponse(c, config, new ApiError("INVALID_JSON"));
      if (error.status === 413) return errorResponse(c, config, new ApiError("PAYLOAD_TOO_LARGE"));
      if (error.status === 415) return errorResponse(c, config, new ApiError("UNSUPPORTED_MEDIA_TYPE"));
      return errorResponse(c, config, new ApiError("INTERNAL_ERROR"));
    }
    // Only the error class name is logged: messages and stacks can contain paths or prompts.
    logger.error("unhandled_error", {
      requestId,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return errorResponse(c, config, new ApiError("INTERNAL_ERROR"));
  });

  return app;
}

/** Adds the common headers to CORS preflight responses without duplicating Vary. */
function decoratePreflight(
  c: Context<AppEnv>,
  preflight: Response,
  config: AppConfig,
  origin: string,
): Response {
  const headers = preflight.headers;
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Vary", "Origin");
  headers.set("X-Request-Id", c.get("requestId") ?? "unknown");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Cache-Control", "no-store");
  if (requestProto(c, config) === "https") {
    headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }
  return preflight;
}
