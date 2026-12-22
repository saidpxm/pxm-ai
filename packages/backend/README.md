# packages/backend

PXM AI 1.0 metadata, release and optional inference relay API. Built with **Hono 4 + Zod 4 on Node.js**, TypeScript, ESM, and Vitest.

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/v1/health` | none | Liveness, version, rate-limit window metadata. |
| `GET` | `/v1/model` | none | PXM 1.0 identity, GGUF file name, fixed official source URL, size limit, sampling defaults, verified manifest checksum when available. |
| `GET` | `/v1/releases/latest` | none | Download list (Windows NSIS, Linux AppImage, macOS DMG, Android APK), resolved URLs, and the validated `release-manifest.json` when the release host serves one (`manifestStatus: "available"`), otherwise `manifestStatus: "unavailable"` with `manifest: null`. |
| `POST` | `/v1/telemetry/download` | none | Strictly validated anonymous download counter. Accepts only an allowlisted artifact id, format and optional source; no free text. |
| `POST` | `/v1/chat` | bearer token | Optional remote inference relay. **Disabled by default**; when disabled it returns a `404 NOT_FOUND` identical to any unknown route. |

All success responses use `{ "data": ..., "meta": { "requestId": "..." } }`. All errors use `{ "error": { "code": "...", "message": "...", "fields"?: [...] }, "meta": { "requestId": "..." } }` with fixed, non-technical messages. Unknown fields, oversized bodies and unsupported methods are rejected without echoing internals.

## Configuration

Every value is parsed at boot; the process exits with a generic message naming only the offending keys. See [`.env.example`](.env.example).

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | `development`, `test` or `production`. |
| `HOST` / `PORT` | `127.0.0.1` / `8787` | Bind address. Keep loopback when behind a reverse proxy. |
| `TRUST_PROXY` | `false` | Trust `X-Forwarded-For` / `X-Forwarded-Proto` only behind your own proxy. When enabled, the rightmost forwarded address is used for rate-limit buckets and HTTPS checks. |
| `ENFORCE_HTTPS` | `true` in production | Rejects requests that are not HTTPS (per forwarded proto when trusted). |
| `CORS_ORIGINS` | empty | Comma-separated **exact** origins. No `*`, wildcard hosts, paths, credentials or plain HTTP except loopback in non-production. Required when remote chat is enabled in production. |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | `60000` / `120` | General per-IP bucket. |
| `TELEMETRY_RATE_MAX` / `CHAT_RATE_MAX` | `30` / `20` | Stricter per-route buckets in the same window. |
| `REMOTE_CHAT_ENABLED` | `false` | Must be `"true"` or `"false"`. |
| `REMOTE_CHAT_TOKEN_SHA256` | unset | Required when remote chat is enabled. Lowercase hex SHA-256 of the bearer token; the plaintext token is never stored server-side. Compare tokens in constant time by hashing the presented value. |
| `UPSTREAM_URL` | `http://127.0.0.1:11434` | Bare origin, HTTPS required except loopback HTTP. The upstream model is fixed server-side to `saidpxm/pxm-1.0`; clients cannot choose it. |
| `UPSTREAM_TIMEOUT_MS` / `UPSTREAM_MAX_RESPONSE_BYTES` / `UPSTREAM_CONCURRENCY` | `60000` / `524288` / `4` | Upstream timeout, response cap and in-flight request semaphore. |
| `RELEASES_BASE_URL` | `https://github.com/saidpxm/pxm-ai/releases/latest/download` | Where `release-manifest.json` is fetched from. HTTPS only except loopback in non-production. |
| `RELEASES_MANIFEST_TIMEOUT_MS` | `5000` | Manifest fetch timeout. |

Starting in production without `ENFORCE_HTTPS=true` logs a warning; put the API behind a TLS-terminating reverse proxy and forward only to `127.0.0.1`.

## Remote chat contract

When `REMOTE_CHAT_ENABLED=true`, `POST /v1/chat` requires `Authorization: Bearer <token>` whose SHA-256 matches `REMOTE_CHAT_TOKEN_SHA256`.

- Body is strict JSON: `messages` (1–20 items, roles `user` or `assistant` only, each content 1–4,000 characters, combined content ≤ 24,000 characters, last message from `user`), optional `systemPrompt` (1–4,000 characters; defaults to the PXM 1.0 prompt), optional `temperature` 0–1.5, `topP` 0.1–1.0 and `maxTokens` 16–1024. Unknown keys are rejected.
- The server injects the upstream model id, `stream: false`, `think: false` and `top_k: 20`; a client cannot override them.
- The upstream response is read with a byte cap and parsed as JSON; only the assistant text is returned. Upstream bodies, headers, URLs and errors are never forwarded.
- Concurrency is capped by `UPSTREAM_CONCURRENCY`; excess requests receive `503 BUSY`. Upstream timeouts return `504 UPSTREAM_TIMEOUT`, other upstream failures `502 UPSTREAM_UNAVAILABLE`. Logs are metadata-only (`requestId`, message count, duration).

## Security controls

- **Headers:** `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, HSTS in production, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy` denying camera/microphone/geolocation/payment/USB, and `X-Request-Id`.
- **Rate limiting:** per client IP (using the forwarded chain only when `TRUST_PROXY=true`), with independent buckets for general, telemetry and chat. Stricter route-level `RateLimit-*` headers are preserved. Responds `429 RATE_LIMITED` with `Retry-After`.
- **Body limits:** JSON bodies are capped before parsing; streaming oversize requests are rejected with `PAYLOAD_TOO_LARGE`.
- **Error envelope:** no stack traces, filesystem paths, environment values, upstream error strings or secret echo. Unexpected failures return `500 INTERNAL_ERROR`.
- **Outbound fetches:** fixed URLs from configuration, HTTPS-only (loopback HTTP allowed for local Ollama), bounded timeouts and response sizes, redirect handling checked.
- **No shell:** the backend never spawns processes or builds commands from request data.

## Development

```bash
pnpm --filter @pxm/backend typecheck
pnpm --filter @pxm/backend test       # Vitest: api.test.ts, chat.test.ts, unit.test.ts
pnpm --filter @pxm/backend build      # emits dist/*.js
node packages/backend/dist/server.js  # after build; reads env directly (no dotenv)
```

Local smoke test:

```bash
NODE_ENV=development PORT=8787 pnpm --filter @pxm/backend start &
curl -s http://127.0.0.1:8787/v1/health
curl -s -X POST http://127.0.0.1:8787/v1/chat -H 'content-type: application/json' -d '{}' -i
```

The second call returns the same `404 NOT_FOUND` envelope as an unknown route while remote chat is disabled.

Tests cover schema strictness, unknown fields, oversized bodies, unsupported methods, CORS allowlisting and preflight, forwarded-IP rate limiting, HTTPS enforcement, manifest validation/caching, header presence, remote-chat auth and the no-leak error envelope. See [`docs/security-audit.md`](../../docs/security-audit.md) for the audit report.
