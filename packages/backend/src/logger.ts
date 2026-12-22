import { createHash } from "node:crypto";

/**
 * Structured JSON logger with key-based redaction. Prompts, message bodies,
 * cookies, authorization headers, tokens and secrets never reach the log sink.
 */

const SECRET_KEY = /authorization|cookie|token|secret|password|prompt|messages|content|body|signature/i;
const MAX_STRING = 200;

export type LogFields = Record<string, unknown>;

function redactValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 3) return "[TRUNCATED]";
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SECRET_KEY.test(key) ? "[REDACTED]" : redactValue(inner, depth + 1);
    }
    return out;
  }
  return "[UNLOGGABLE]";
}

/** Exported for tests: redacts denied keys at any depth. */
export function redact(fields: LogFields): LogFields {
  return redactValue(fields, 0) as LogFields;
}

/** Stable short fingerprint for correlating a client IP inside one process without storing it. */
export function fingerprint(value: string, salt: string): string {
  return createHash("sha256").update(salt).update("\0").update(value).digest("hex").slice(0, 24);
}

type Level = "info" | "warn" | "error";

export interface Logger {
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}

export function createLogger(options: { quiet?: boolean } = {}): Logger {
  function emit(level: Level, message: string, fields: LogFields = {}): void {
    if (options.quiet) return;
    const record = {
      ts: new Date().toISOString(),
      level,
      msg: message,
      ...redact(fields),
    };
    const line = JSON.stringify(record);
    if (level === "error") process.stderr.write(`${line}\n`);
    else process.stdout.write(`${line}\n`);
  }
  return {
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
  };
}
