import type { ContentfulStatusCode } from "hono/utils/http-status";

/** Error codes and fixed, non-technical messages. Detailed causes are never sent to clients. */
export const ERRORS = {
  INVALID_JSON: { status: 400, message: "Request body must be valid JSON." },
  VALIDATION_ERROR: { status: 400, message: "Request validation failed." },
  ORIGIN_NOT_ALLOWED: { status: 403, message: "Origin is not allowed." },
  TLS_REQUIRED: { status: 403, message: "HTTPS is required." },
  NOT_FOUND: { status: 404, message: "Resource not found." },
  UNAUTHORIZED: { status: 401, message: "Authentication required." },
  METHOD_NOT_ALLOWED: { status: 405, message: "Method not allowed." },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: "Content-Type must be application/json." },
  PAYLOAD_TOO_LARGE: { status: 413, message: "Request body is too large." },
  RATE_LIMITED: { status: 429, message: "Too many requests. Try again later." },
  BUSY: { status: 503, message: "The service is busy. Try again shortly." },
  UPSTREAM_TIMEOUT: { status: 504, message: "The local model timed out." },
  UPSTREAM_UNAVAILABLE: { status: 502, message: "The local model is unavailable." },
  INTERNAL_ERROR: { status: 500, message: "Internal error." },
} as const;

export type ErrorCode = keyof typeof ERRORS;

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: ContentfulStatusCode;
  readonly fields?: string[];
  readonly headers?: Record<string, string>;

  constructor(code: ErrorCode, options: { fields?: string[]; headers?: Record<string, string> } = {}) {
    super(ERRORS[code].message);
    this.name = "ApiError";
    this.code = code;
    this.status = ERRORS[code].status as ContentfulStatusCode;
    if (options.fields && options.fields.length > 0) this.fields = options.fields.slice(0, 8);
    if (options.headers) this.headers = options.headers;
  }
}

/** Converts a Zod issue list into safe, value-free field paths. */
export function fieldPaths(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey> }>): string[] {
  const paths = issues.map((issue) => {
    const joined = issue.path.map((segment) => String(segment)).join(".");
    return joined || "(root)";
  });
  return [...new Set(paths)].slice(0, 8);
}
