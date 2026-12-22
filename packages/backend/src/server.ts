import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { loadConfig, type AppConfig } from "./config.js";
import { createLogger } from "./logger.js";

function summarize(config: AppConfig): Record<string, unknown> {
  return {
    nodeEnv: config.nodeEnv,
    host: config.host,
    port: config.port,
    trustProxy: config.trustProxy,
    enforceHttps: config.enforceHttps,
    corsOrigins: config.corsOrigins,
    remoteChatEnabled: config.remoteChatEnabled,
    upstreamUrl: config.upstreamUrl,
    releasesManifestUrl: config.releasesManifestUrl,
    rateLimit: config.rateLimit,
    // Deliberately omitted: remoteChatTokenSha256 (key material for offline guessing).
  };
}

function main(): void {
  const logger = createLogger();
  let config: AppConfig;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    // Configuration errors name only the offending keys, never values.
    logger.error("configuration_invalid", { reason: error instanceof Error ? error.message : "unknown" });
    process.exit(1);
  }

  const app = createApp(config, { logger });

  const server = serve(
    { fetch: app.fetch, hostname: config.host, port: config.port },
    (info) => {
      logger.info("server_started", { ...summarize(config), address: info.address, port: info.port });
      if (!config.enforceHttps && config.nodeEnv === "production") {
        logger.warn("tls_enforcement_disabled", { hint: "Set ENFORCE_HTTPS=true behind a TLS-terminating proxy." });
      }
    },
  );

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info("server_stopping", { signal });
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    server.close(() => {
      clearTimeout(force);
      process.exit(0);
    });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main();
