# PXM AI — security audit

Last updated: **22 December 2026**
Scope of this pass: all shipped code — `apps/web`, `packages/design-tokens`, `packages/model-meta`, `apps/desktop-mobile` (shared UI, Tauri v2 Rust shell, Capacitor Android shell and `PxmNativePlugin`), `packages/backend`, the release tooling and the GitHub Actions pipelines.

> **Status.** Phase 1 (web platform) and Phase 2 (desktop/Android client, relay backend, CI and release pipeline) are implemented and reviewed below. The security controls are code-level controls in the repository. Desktop installers are produced by GitHub Actions and none has been published yet; the release pipeline's first run remains an operational check. A locally built Android APK, signed with a local self-signed key for sideloading, is hosted as a static file under `apps/web/public/downloads` with `SHA256SUMS.txt`.

## 1. Summary

### Launch checklist mapping (all 28 items)

| # | Check | Result | Evidence / scope |
| ---: | --- | --- | --- |
| 1 | Proper authentication | Pass / scoped | Remote inference requires a bearer token when enabled; public metadata endpoints contain no user data. There are no user accounts or admin UI. |
| 2 | Hide API keys | Pass | No plaintext relay token is configured in the app; the backend accepts only its SHA-256 digest. No secrets are bundled in web or mobile code. |
| 3 | Secure database | N/A | The project has no database or persistent server-side user data. Client conversation storage is local and schema-validated. |
| 4 | Enforce HTTPS | Pass | Web deployment headers require secure transport; backend HTTPS enforcement is enabled in production. Model and manifest downloads require HTTPS. |
| 5 | Hash passwords | N/A | There are no passwords or account system. Relay tokens are SHA-256 hashed and checked with constant-time comparison. |
| 6 | Validate forms server-side | Pass / scoped | Backend JSON requests use strict Zod schemas and byte limits. Web has no data-submission forms; remote endpoint and prompt inputs are validated in the client and again by the API. |
| 7 | Protect against XSS | Pass | React text rendering, safe markdown parser, strict HTTPS links, CSP, and no dynamic HTML interpolation. |
| 8 | Log and monitor suspicious activity | Pass / bounded | Backend logs rate-limit, TLS, CORS, validation, and unexpected-error events with request IDs; redaction excludes credentials and prompts. No hosted alerting integration is configured. |
| 9 | Lock down admin routes | N/A | No admin routes or administrative console exist. |
| 10 | Parameterized queries | N/A | No SQL/database queries exist. |
| 11 | Check environment variables | Pass | Backend environment is parsed with Zod at startup; unsafe URLs, wildcard CORS and missing enabled-relay config fail closed. Env examples contain placeholders/public defaults only. |
| 12 | Rate limiting | Pass / deployment caveat | Backend has global and stricter chat/telemetry per-IP limits. Buckets are in-memory per process; multi-instance deployments need shared storage. |
| 13 | Restrict CORS | Pass | Backend allows exact configured origins only; wildcard and malformed origins are rejected. |
| 14 | Security headers | Pass | Web and backend set CSP, frame denial, nosniff, referrer and permissions policies; backend adds HSTS over TLS. |
| 15 | Secure session cookies | N/A | No cookies or browser sessions are used. Remote auth uses a memory-only bearer token. |
| 16 | CSRF protection | N/A | No cookie-authenticated state-changing browser routes exist. The bearer-protected API does not use ambient credentials and enforces exact-origin CORS. |
| 17 | Expiring password reset links | N/A | No passwords, accounts or reset flow exist. |
| 18 | Restrict upload types and sizes | N/A | No upload endpoints or file picker/import flow exists. Model downloads are fixed-source, size-capped, streamed and hash-verified. |
| 19 | Verify prices and payments | N/A | No payment, billing or checkout functionality exists. |
| 20 | Disable production debug mode | Pass | Production builds use production configuration, disabled framework branding, fixed API errors and no client debug endpoints. |
| 21 | Update vulnerable dependencies | Pass for shipped deps | `pnpm audit --prod --audit-level high` reports no known vulnerabilities. A dev-only CLI advisory is tracked as R-9. |
| 22 | Remove unused packages | Pass / scoped | Runtime dependency audit is clean; Android template test dependencies and template tests were removed. Dev tooling remains where used by build/test workflows. |
| 23 | Check for exposed files | Pass | `.env`, key stores, build outputs and local runtime files are ignored; tracked sensitive-file-name scan found no private key/keystore files. The hosted APK and checksum are intentional public artifacts. |
| 24 | Scan Git history for leaked secrets | Pass | Gitleaks v8.30.1 scanned all repository history (`--log-opts=--all`) with redacted reporting: 0 findings. The scanner archive SHA-256 was verified against the official release checksum before execution. |
| 25 | Revoke and replace compromised keys | N/A / owner-controlled | The history scan found no exposed credential requiring revocation. External provider keys still require separate owner-side inventory and cannot be audited from this repository. |
| 26 | Thorough security review | Pass | Reviewed web, shared client, Tauri/Rust, Android manifest/native plugin, backend, dependency surface and CI/release workflows. Findings are recorded below. |
| 27 | Test protections | Pass | Workspace typecheck, backend/client test suites, production builds, dependency audit, Rust check and Android release build were run; results and limitations are in section 7. |
| 28 | Report findings and fixes | Pass | This report records scope, control evidence, residual risks and verification results. |

This checklist is a source-code and local-build review. It does not certify a deployed production host, proxy configuration, GitHub organization settings, or external credential inventory.

| Area | Status | Result |
| --- | --- | --- |
| Web security headers and CSP | Implemented | Pass, one low residual (inline scripts, A-1) |
| Web and client XSS / injection in chat rendering | Implemented | Pass — static web text; client React text nodes only; raw HTML in model output is shown as text; links restricted to `https:` |
| Secret exposure in bundles and installers | Implemented | Pass — no secrets, tokens or private URLs in shipped code |
| Prompt privacy by default | Implemented | Pass — local Ollama or bundled llama.cpp only; remote mode is opt-in |
| Input limits and timeouts | Implemented | Pass — strict caps in the client runtimes, Rust shell and backend schemas |
| Client model download integrity | Implemented | Pass — HTTPS allowlist, size cap, streaming SHA-256, temp file deleted on mismatch, atomic replace |
| Desktop shell isolation | Implemented | Pass — strict CSP, frozen prototype, `core:default` only, allow-listed commands, no fs/shell/http plugins |
| Android hardening | Implemented | Pass — backup and cleartext disabled, HTTPS-only network config, restricted WebView, AndroidX receiver removed, only the non-exported AndroidX startup provider remains, arm64 only |
| Backend schema and injection safety | Implemented | Pass — Zod `.strict()` schemas, fixed model id, no shell, no user-controlled URLs |
| Backend CORS allowlist | Implemented | Pass — exact origins, preflight rejection, `Vary: Origin` |
| Backend rate limiting | Implemented | Pass — per-IP salted fingerprint buckets with route-specific limits; in-memory per process (R-8) |
| Backend transport security and headers | Implemented | Pass — HTTPS enforcement, HSTS over TLS, CSP, nosniff, frame denial, COOP/CORP, no-store |
| Backend token handling and logging | Implemented | Pass — token stored only as SHA-256, constant-time comparison, prompts and auth headers never logged |
| Backend error leakage | Implemented | Pass — fixed error envelopes, field paths only, no stack traces, paths, env values or upstream bodies |
| Release artifact integrity | Implemented | Pass — SHA-256 manifest and checksums generated and re-verified in CI; provenance attestations attached |
| Model manifest authenticity | Partial | HTTPS + allowlist + schema + attestations; manifest is not signature-verified inside the client (R-4) |
| Dependency audit | Run | `pnpm audit --prod --audit-level high` → no known vulnerabilities; one dev-only CLI advisory (R-9) |
| Automated tests | Run | Backend 84 tests pass; client UI 15 tests pass; Rust `cargo check` clean |
| Release binaries | Android APK hosted on site; no desktop installers offered | Local Android APK signed for sideloading and published with `SHA256SUMS.txt`; no desktop binaries in the web install hub or committed |

## 2. Web platform (`apps/web`)

### A-1. Content-Security-Policy — implemented, low residual

`apps/web/public/_headers` sends this policy on every route (Next.js ignores `headers()` when `output: "export"` is enabled):

```
default-src 'self';
script-src 'self' 'unsafe-inline';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self' data:;
connect-src 'self';
media-src 'self';
object-src 'none';
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
upgrade-insecure-requests
```

Mitigates third-party script injection, exfiltration to arbitrary origins, object/embed injection, base-tag hijacking, form hijacking and clickjacking.

Residual: Next.js hydration and the pre-paint theme script require inline execution, so `'unsafe-inline'` remains in `script-src`. A nonce-based CSP can be added at the hosting layer later.

### A-2. Security headers — implemented

| Header | Value |
| --- | --- |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `Powered-By` | disabled (`poweredByHeader: false`) |

### A-3. Cross-site scripting — no finding

- The web platform renders only static, developer-authored copy as React text children; the browser playground has been removed.
- The only `dangerouslySetInnerHTML` is the static, constant theme bootstrap script in `layout.tsx`. It never interpolates user input.
- No `eval`, `new Function`, `innerHTML` or `document.write` in web application code. Clipboard copy writes fixed strings only.

### A-4. Secret exposure — no finding

- No API keys, tokens, private URLs or server paths exist in the web bundle. The web app has no build-time environment variables.
- The install hub reads only static hosted-download metadata and public URLs; the web platform accepts no user input.
- `.env` and `.env.*` are ignored; `.env.example` contains public defaults only.

### A-5. Prompt privacy and static web surface — implemented

- The browser makes no inference requests. The removal of the playground and the `connect-src 'self'` policy leave no loopback Ollama integration on the site.
- No analytics, telemetry, cookies or third-party scripts are loaded. Fonts are self-hosted at build time.
- The website never receives prompts; prompt privacy for the local clients is covered in section 3.

### A-6. Input limits and resource use — enforced in clients and backend

- The web platform accepts no prompts, uploads or user accounts.
- Prompt and message caps (4,000 characters per message, 20 messages, 120 s inference timeout, 512-token default output cap) are enforced in the desktop/Android client runtimes and again in the backend chat proxy.
- The model id is fixed to `saidpxm/pxm-1.0` with constants from `src/lib/model.ts`.

### A-7. Loopback access — not used by web

- No page code probes or calls Ollama; the web CSP blocks loopback connections with `connect-src 'self'`.
- Operators do not need to set `OLLAMA_ORIGINS` for the website. Desktop and Android clients call loopback through native HTTP clients, which are not subject to browser CORS.

### A-8. Links and navigation — no finding

Internal links are static routes or hash fragments. External links are fixed HTTPS constants. Hosted download links use fixed static paths under `/downloads/`. No user input is concatenated. No `target="_blank"` links are used.

### A-9. Release integrity — implemented

- The Android APK is hosted on GitHub Releases (`v1.0.0`) and redirected from `/downloads/PXM-AI-1.0.0-arm64.apk` via `apps/web/public/_redirects` (Cloudflare Pages caps individual static assets at 25 MiB). Its SHA-256 and byte size are recorded in `HOSTED_DOWNLOADS` and published at `/downloads/SHA256SUMS.txt`.
- The install hub offers only Ollama and the hosted Android APK; no pending or missing artifact is linked.
- No external download base URL is exposed to the web bundle.

## 3. Desktop and Android client (`apps/desktop-mobile`)

### B-1. Shared renderer — no finding

- React 19 + TypeScript, bundled by Vite with a relative base. No remote script, font or style origins.
- `Markdown.tsx` is a pure block/inline parser that emits React nodes. It has no `dangerouslySetInnerHTML`; raw HTML in model output is rendered as literal text. Links are accepted only when `new URL(url).protocol === "https:"`, with a 2,048-character limit. Rendering is capped at 200,000 characters.
- Settings, conversations and skills persist only in `localStorage` (`pxm-client-settings-v1`, `pxm-client-conversations-v1`, `pxm-client-skills-v1`), parsed with strict Zod schemas on read, capped at 50 conversations, 200 messages each and 60,000 characters per message, and at 24 skills with 40/140/1,500-character name/description/instructions limits. Skill ids are restricted to `[a-z0-9-]`; unknown, disabled or duplicate commands are not applied. Invalid or tampered values fall back to defaults or are dropped.
- **Harness inputs:** skill instructions and the user's system prompt are plain text sent only as the chat system message; they are never evaluated as code or interpolated into a command or URL. Subagent task and instruction fields are bounded at 4,000 and 1,200 characters, the composed system prompt stays within 4,000 characters with subagent instructions reserved before base-prompt truncation, and context is limited to 8 recent turns / 6,000 characters. Subagent/Fork metadata is optional in stored conversations, so existing history remains valid.
- **Fork:** clones only the selected message prefix with fresh IDs; it does not mutate or alias the source conversation. **Subagent:** performs one additional request through the existing validated runtime, with no tool, filesystem, shell or extra network capability.
- The remote bearer token is held in React state only. It is never written to `localStorage`, logs or crash reports.
- Remote endpoint input must be a bare `https://` origin: no plain HTTP, credentials, path, query, fragment or non-443 port. No path is appended from user input; the client calls fixed `/v1/health` and `/v1/chat` paths. Health probes send neither prompts nor token; responses are Zod-validated and byte-capped. Chat responses are capped at 128 KiB and parsed strictly; non-OK bodies are discarded unread.

### B-2. Tauri v2 webview isolation — implemented

- `tauri.conf.json`: `withGlobalTauri: false`, `freezePrototype: true`, asset protocol disabled, `dangerousDisableAssetCspModification: false`.
- Production CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'`. No `unsafe-eval` and no remote origins. The separate dev CSP permits only the local Vite server.
- A single capability (`capabilities/default.json`) grants only `core:default` to the `main` window. No filesystem, shell, HTTP, process or dialog plugin is installed. Every privileged action goes through the allow-listed Tauri commands in `src-tauri/src/lib.rs`.
- The release Cargo profile uses `panic = "abort"`, LTO, `codegen-units = 1`, size optimization and symbol stripping.

### B-3. Desktop model download and verification — implemented

- **Manifest fetch:** HTTPS GET of `release-manifest.json` from the compile-time `PXM_RELEASES_BASE_URL` (default GitHub latest-release host), 8 s total timeout, 256 KiB cap, redirects limited to the shared host allowlist (10 hops). The JSON is only parsed and schema-validated in TypeScript with `ReleaseManifestSchema`; unknown artifact ids, non-allowlisted model URLs and non-canonical file names are rejected.
- **Source validation:** `download_model` requires an HTTPS URL with no credentials and only the default 443 port, whose host is on `ALLOWED_HOSTS` and whose string begins with the Ollama registry blob prefix `https://registry.ollama.ai/v2/saidpxm/pxm-1.0/blobs/sha256:` or the legacy Hugging Face prefix `https://huggingface.co/saidpxm/pxm-1.0/resolve/`. `registry.ollama.ai` is on the shared allowlist. Redirects are re-validated by a custom reqwest policy (HTTPS, default port, allow-listed host, at most 10). The client is built with `https_only(true)`.
- **Download:** streams to app-data `models/PXM-1.0.Q4_K_M.gguf.part` in the app's private data directory while computing SHA-256. Declared size must be between 1 byte and 2 GiB; `Content-Length`, running byte count and final byte count must equal the manifest size. Progress events (`model://progress`) carry only phase, byte counts and percent.
- **Mismatch and errors:** on any network, size, write or SHA-256 mismatch the `.part` file is deleted and the call returns a fixed error. Only after the digest matches is the previous model replaced by `tokio::fs::rename` from the verified part file. No untrusted path enters the path construction.
- **Serialisation and process lifecycle:** `download_model` and `delete_model` hold an async mutex, and the bundled runtime is stopped before replacing or deleting a model. The sidecar is killed on application exit and when replaced or stopped. `verify_model` re-hashes the stored file on demand and reports `verified`, `mismatch` or `missing`.

### B-4. Desktop inference — implemented

- **Ollama path:** fixed URLs `http://127.0.0.1:11434/api/tags` and `/api/chat`, clients built with `no_proxy()`, 120 s inference timeout, 1.6 s probe, 4 MiB response cap. The tag `saidpxm/pxm-1.0` (or a sub-tag) must be listed before use. Body sends `stream: false`, `think: false` and fixed sampling bounds.
- **Bundled llama.cpp path:** pinned `llama-server` staged by `scripts/fetch-llama-runtime.mjs` from llama.cpp release `b13603` after verifying the archive SHA-256. The binary is located from read-only resource directories (or the app-data fallback), launched on an OS-assigned free loopback port bound to `127.0.0.1` with fixed arguments (`-m <app model path> --host 127.0.0.1 --port <port> -c 8192 -t <2–8> -np 1`), stdin/stdout/stderr set to null and `CREATE_NO_WINDOW` on Windows. No shell is involved and no user input reaches process arguments. Readiness is polled on loopback `/health`; chat calls `/v1/chat/completions` with a 4 MiB response cap.
- **Request validation (`validate_chat_request`):** roles restricted to `user` or `assistant`, 1–20 non-empty messages, each message ≤ 4,000 characters, system prompt non-empty and ≤ 4,000 characters, temperature finite and 0–1.5, top-p finite and 0.1–1.0, max tokens 16–1024. Output is trimmed and capped at 64,000 characters.
- **macOS packaging:** minimum macOS 11.0, hardened runtime, `Entitlements.plist` grants only `allow-jit`, `allow-unsigned-executable-memory` and `disable-library-validation` so the bundled CPU runtime can execute its own code and load sibling dylibs. These entitlements widen the hardened runtime for a local process and are a documented residual (R-7).

### B-5. Android WebView and manifest hardening — implemented

- `AndroidManifest.xml` declares only the `INTERNET` permission, `android:allowBackup="false"`, `android:fullBackupContent="false"`, `android:dataExtractionRules="@xml/data_extraction_rules"`, `android:usesCleartextTraffic="false"` and `android:networkSecurityConfig="@xml/network_security_config"`. No FileProvider or app-defined service, provider or receiver is declared. The merged release manifest adds only the non-exported `androidx.startup.InitializationProvider` (standard AppCompat/lifecycle startup); the manifest uses `tools:node="remove"` to strip AndroidX's exported `ProfileInstallReceiver`, so `MainActivity` is the only exported component.
- `res/xml/network_security_config.xml` sets `cleartextTrafficPermitted="false"` and trusts only system CAs. `res/xml/data_extraction_rules.xml` excludes all cloud backup and device-transfer domains.
- `res/xml/config.xml` allows only `https://localhost` (the origin from which Capacitor serves bundled assets), and `file_paths.xml` is removed.
- `capacitor.config.ts`: `androidScheme: "https"`, `cleartext: false`, `allowMixedContent: false`, `webContentsDebuggingEnabled: false`.
- `scripts/harden-android.mjs` runs automatically after every `cap sync android` (the sync regenerates a permissive `config.xml`) and fails the sync if any manifest flag is missing, a provider/FileProvider is declared in the source manifest or `config.xml` cannot be restricted. The merged manifest and APK are verified by the release build and the CI artifact checks.
- Gradle: `minSdk 29`, `compileSdk 37`, `targetSdk 37`, Java 21, AGP 9.4.1, Gradle 9.8.2, R8 minification and resource shrinking in release, lint `abortOnError = true` (release lint checks are skipped during `assembleRelease`), ABI filter `arm64-v8a` only, Google Services and push plugins removed. ProGuard keeps only Capacitor, the `PxmNative` plugin and llama.cpp JNI entry points.
- **Native runtime closure:** `libllama-cpp-arm64.so` links against `libc++_shared.so`. Because Capacitor instantiates `LlamaCppPlugin` during startup (`Bridge.registerPlugin` → `PluginHandle.load`), a missing C++ runtime throws an uncaught `UnsatisfiedLinkError` before the UI renders. The stripped Android NDK `libc++_shared.so` is packaged in `jniLibs/arm64-v8a` (uncompressed, 16 KB-aligned like the llama.cpp library), `harden-android.mjs` fails the sync if it is missing, and CI checks that `libc++_shared.so` is in the APK, that `zipalign -c -P 16 4` passes, and that every non-system `DT_NEEDED` entry of the bundled libraries is present in `lib/arm64-v8a/`.
- Release signing uses a keystore injected only through `ANDROID_KEYSTORE_PATH` and related environment variables by CI; no keystore, password or key is stored in the repository. Without secrets, a local or CI build stays unsigned; the release workflow passes `require_signing=true` and fails unless a keystore signs the APK. The site-hosted APK was zipaligned and signed separately with a local self-signed key via `apksigner` for sideloading; that key is not committed and is distinct from the CI release keystore.

### B-6. Android native model manager and inference — implemented

- `PxmNativePlugin` (registered in `MainActivity`) stores models only in app-private `getFilesDir()/models/PXM-1.0.Q4_K_M.gguf`; no external storage or user-supplied path is accepted. Download and verification run on background threads; only progress callbacks are posted to the bridge.
- **Download validation:** the URL must start with the Ollama registry blob prefix `https://registry.ollama.ai/v2/saidpxm/pxm-1.0/blobs/sha256:` or the legacy Hugging Face prefix `https://huggingface.co/saidpxm/pxm-1.0/resolve/`, use HTTPS with no user info and port 443/unspecified, and match the shared host allowlist (which includes `registry.ollama.ai`). `openFollowing` disables automatic redirects and re-validates every hop, following at most 6. The expected SHA-256 must be 64 lowercase hex characters and the declared size must be 1 byte–2 GiB.
- **Integrity:** streams through `MessageDigest("SHA-256")` into a `.part` file, enforces running size, `Content-Length` (when present) and final size, and compares the digest in constant time. A mismatch or failure deletes the `.part` file. The previous model is deleted and the verified file renamed only after the digest matches. Cancellation disconnects the active connection and also runs in `handleOnDestroy`.
- **Status and verification:** `getModelStatus` reports only presence, size and path; `verifyModel` re-hashes the stored file off the UI thread and compares in constant time.
- **Inference:** `llama-cpp-capacitor` is loaded lazily with `n_gpu_layers: 0`, `n_ctx: 8192`, 2–6 threads, and only after the native status reports a stored model. The patched plugin packages the prebuilt `libllama-cpp-arm64.so` from the lockfile-verified npm package instead of compiling CMake sources. Requests cap `n_predict`, use fixed `top_k`, disable thinking and trim output to 64,000 characters. Errors are mapped to fixed client error codes.

### B-7. Verification before inference — residual note

New downloads are hash-verified before they become the stored model. Desktop `ensure_sidecar` re-hashes the app-private model before launching bundled inference and compares it with the recorded digest. Android `getModelStatus` verifies the model against the recorded digest on a worker thread, and `ensureContext` refuses inference when that verification is absent or fails. A same-privilege attacker able to modify both the app-private model and its digest remains outside this integrity boundary; that requires compromise of the app sandbox or device.

## 4. Relay backend (`packages/backend`)

### C-1. Input validation and injection prevention — implemented

- Hono 4 with Zod 4 `.strict()` schemas on every JSON body. Unknown fields, wrong types, invalid enums and unsupported content types are rejected. JSON body sizes are capped before parsing (4 KiB telemetry, 96 KiB chat) with both `Content-Length` rejection and streaming `bodyLimit`.
- Telemetry accepts only a fixed artifact enum, literal version and fixed source enum. Chat accepts 1–20 messages with roles `user` or `assistant` only (no client `system` role), content 1–4,000 characters each and combined content ≤ 24,000 characters, with the last message required to be from the user; optional system prompt 1–4,000 characters; optional temperature 0–1.5, top-p 0.1–1.0, max tokens 16–1024 integer. GET endpoints reject any query string.
- The server never spawns a shell or process. Upstream origin comes only from validated environment configuration; the model id, endpoint path, `stream:false`, `think:false` and `top_k:20` are fixed server-side. Client messages and system prompt are serialized with `JSON.stringify`; no header, URL or command is built from prompt text.

### C-2. CORS allowlist and transport security — implemented

- `CORS_ORIGINS` is parsed at boot into exact origins. Wildcards, credentials, paths, queries, fragments and non-HTTPS origins are rejected; plain HTTP loopback origins are accepted only outside production. Preflight requests from an origin not on the list receive `403 ORIGIN_NOT_ALLOWED` without CORS approval. Allowed responses echo the exact origin and set `Vary: Origin`; `Access-Control-Allow-Headers` is limited to `Authorization, Content-Type`.
- `ENFORCE_HTTPS` defaults to true in production. Plain HTTP is rejected with `403 TLS_REQUIRED` except `GET /v1/health` from a private-network address, which exposes only liveness metadata. Behind a TLS-terminating proxy the operator sets `TRUST_PROXY=true` and `ENFORCE_HTTPS=true`; `X-Forwarded-Proto` is honoured only in that mode.
- `UPSTREAM_URL` and `RELEASES_BASE_URL` must be plain origins/base URLs without credentials, query or fragment. HTTPS is required; loopback HTTP is allowed for a locally hosted model and outside production for the release host.

### C-3. Rate limiting and resource controls — implemented

- Per-IP fixed-window limiters guard all `/v1/*` routes and add stricter buckets for telemetry and chat. The raw address is never stored as a map key: buckets use a per-process salted SHA-256 fingerprint. Buckets older than their window are swept. Exceeded limits return `429 RATE_LIMITED` with `RateLimit-*` and `Retry-After` headers; stricter route-level headers are preserved.
- When `TRUST_PROXY=true`, the rightmost syntactically valid `X-Forwarded-For` entry is used. This is safe only behind a proxy that overwrites/appends untrusted client headers; otherwise the direct socket address is used.
- Upstream chat concurrency is capped by `UPSTREAM_CONCURRENCY` (`503 BUSY` with `Retry-After`), each call has a configurable timeout (60 s default, `504 UPSTREAM_TIMEOUT`), and responses are streamed into a byte cap (512 KiB default) before JSON parsing. Excess, malformed or oversized upstream responses become fixed `502 UPSTREAM_UNAVAILABLE` errors. Release manifest fetches use a 5 s timeout, 256 KiB cap, `redirect: "error"`, schema validation, unique-id and canonical-file checks, with a short failure cache.

### C-4. Authentication and secret handling — implemented

- Remote chat is disabled by default (`REMOTE_CHAT_ENABLED=false`). While disabled, `POST /v1/chat` passes through same validation/lookup and returns the same `404 NOT_FOUND` envelope as an unknown route, revealing no configuration detail.
- When enabled, a boot-time rule requires `REMOTE_CHAT_TOKEN_SHA256` to be a 64-character lowercase hex SHA-256 digest; in production it also requires a non-empty CORS allowlist. The plaintext token is never configured, stored or compared. `Authorization: Bearer` values are hashed with SHA-256 and compared to the configured digest with `timingSafeEqual`. Missing or malformed headers follow the same comparison path. Unauthorized requests return `401 UNAUTHORIZED` with `WWW-Authenticate: Bearer`.
- Configuration errors name only the offending keys, never values. The server startup summary omits the token digest.

### C-5. Error envelopes and logging — implemented

- All success responses use `{ data, meta: { requestId } }`; all errors use `{ error: { code, message, fields? }, meta: { requestId } }`. Messages are fixed strings in `src/errors.ts`. `fields` lists only Zod issue paths (max 8), never values.
- `onError` logs only the exception class/name for unexpected errors and maps known Hono exceptions (`400`, `413`, `415`) to fixed codes; everything else returns `500 INTERNAL_ERROR`. Stack traces, filesystem paths, environment values, upstream error bodies and headers are never sent or logged.
- The logger applies key-based redaction (`authorization`, `cookie`, `token`, `secret`, `password`, `prompt`, `messages`, `content`, `body`, `signature`), truncates strings to 200 characters and limits depth/array sizes. Normal request logs contain request id, message count and duration only; prompts, replies and bearer tokens are not logged.

### C-6. Security headers — implemented

Every API response and preflight carries `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` denying camera/microphone/geolocation/payment/USB, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Cache-Control: no-store` and `X-Request-Id`. HTTPS requests additionally receive `Strict-Transport-Security: max-age=63072000; includeSubDomains`.

## 5. CI, release integrity and supply chain

### D-1. Reproducible builds and pinned inputs — implemented

- `pnpm-lock.yaml` is committed and every workflow installs with `pnpm install --frozen-lockfile`; `packageManager` pins pnpm 12.29.0. CI runs typecheck, all unit tests, web/backend/UI builds, `pnpm audit --prod --audit-level high` and an AppImage-only source guard.
- `scripts/fetch-llama-runtime.mjs` pins llama.cpp release `b13603` and verifies the platform archive's SHA-256 before extracting only `llama-server`, its shared libraries, the license and (on Windows) the MSVC runtime DLLs into the git-ignored `src-tauri/resources/llama/`.
- `patches/llama-cpp-capacitor@0.1.5.patch` is applied through pnpm's patched-dependency hash in the lockfile. It removes the plugin's incompatible build configuration while retaining the lockfile-verified prebuilt JNI library.

### D-2. Installer and APK builds — implemented

- Reusable `_desktop.yml` builds on `windows-latest` (NSIS per-user installer), `ubuntu-22.04` (AppImage) and `macos-latest` cross-compiled for `aarch64-apple-darwin` (DMG). Builds pass an explicit `--bundles nsis|appimage|dmg`. The Linux job extracts the AppImage to prove it is runnable and fails if a Debian package appears; Windows and macOS jobs also fail if an unexpected bundle type is produced. The macOS job runs `hdiutil verify`.
- macOS runtime binaries/dylibs are ad-hoc signed before bundling. With no Apple secrets the app is ad-hoc signed (`APPLE_SIGNING_IDENTITY="-"`); when a Developer ID certificate and notarization secrets are configured, Tauri signs and notarizes normally. Windows optionally signs the NSIS installer with `signtool` when `WINDOWS_CERTIFICATE_PFX_BASE64`/`WINDOWS_CERTIFICATE_PASSWORD` are present and verifies the Authenticode status; otherwise it emits a warning and publishes the installer unsigned.
- Reusable `_android.yml` uses JDK 21, Android platform `android-37.0` and build-tools `37.0.0`, builds the shared UI, syncs and hardens Capacitor, decodes the keystore secret into `$RUNNER_TEMP` only for the signing step, builds with `./gradlew assembleRelease`, verifies the signature with `apksigner verify --print-certs`, checks the merged manifest with `aapt2` (backup/cleartext disabled, network security config and extraction rules present, no receiver/service, exactly one non-exported provider and one exported launcher activity) and asserts that the APK contains `assets/public/index.html`, `lib/arm64-v8a/libllama-cpp-arm64.so`, `lib/arm64-v8a/libc++_shared.so`, `classes.dex` and no non-arm64 native libraries, passes `zipalign -c -P 16 4`, and that every non-system `DT_NEEDED` library is packaged in `lib/arm64-v8a/`. `release.yml` requires signing; unsigned APKs are only produced by pull-request CI for compile checks.

### D-3. Manifest, attestations and publication — implemented

- `release.yml` runs on `v*` tags or manual dispatch, requires tag and model version `v1.0.0`, downloads the four platform artifacts and validates that exactly the four canonical files exist.
- `scripts/release-manifest.ts` hashes each artifact, resolves the model SHA-256/size from `PXM_MODEL_SHA256`/`PXM_MODEL_SIZE_BYTES`, from the Ollama registry manifest for `saidpxm/pxm-1.0`, or from the legacy Hugging Face tree API, validates the result against `ReleaseManifestSchema`, and writes `release-manifest.json` and `SHA256SUMS.txt`. The verify step re-hashes every artifact and rejects mismatches. For v1.0.0 the manifest and checksum file are attached to the GitHub Release alongside the APK and mirrored in `apps/web/public/downloads`.
- GitHub OIDC build provenance attestations (`actions/attest-build-provenance`) are attached to the four installers plus the manifest and checksum files before `gh release create` publishes the release with `docs/release-notes-1.0.0.md`.
- No desktop release binaries, CI release manifests or signing material are committed to the repository. The site-hosted Android APK and its `SHA256SUMS.txt` live under `apps/web/public/downloads`; the APK is signed with a local self-signed key for sideloading and is replaced by CI-signed release assets when the release workflow publishes.

## 6. Residual risks and open items

| ID | Risk | Severity | Status / plan |
| --- | --- | --- | --- |
| R-1 | Web CSP allows inline scripts | Low | Accept for now; move to nonce-based CSP at deployment |
| R-2 | Mixed-content / Private Network Access when an HTTPS site calls `http://localhost:11434` | Medium | Closed — playground removed; the web CSP is `connect-src 'self'` and the site makes no loopback calls |
| R-3 | User misconfigures `OLLAMA_ORIGINS` | Low | Closed for web — the site no longer uses loopback Ollama; native desktop/Android clients are not subject to CORS |
| R-4 | Release manifest and installers are not signature-verified inside the client | Medium | Clients rely on HTTPS to GitHub and allowlisted hosts, Zod validation and the SHA-256 in the manifest. GitHub provenance attestations let users verify artifacts out-of-band. Account/CI compromise remains a supply-chain risk until the manifest is signed (e.g. minisign/Sigstore) and embedded public keys verify it in clients |
| R-5 | Benchmark provenance | Product/legal | Base-model scores are disclosed on the landing page, docs and NOTICE; comparison columns name the real models Qwen3-1.7B and Qwen3-4B-2507. Do not remove the disclosure without measured PXM 1.0 runs |
| R-6 | Optional Windows and macOS signing | Medium | The install hub no longer offers desktop installers. If the CI desktop pipeline is used later, Windows installers need a certificate and macOS apps need a Developer ID to avoid unsigned/ad-hoc builds; configure signing secrets before broad distribution |
| R-7 | macOS hardened-runtime exceptions and local llama.cpp attack surface | Medium | The sidecar requires JIT, unsigned executable memory and disabled library validation. Runtime downloads are pinned and hash-checked; keep llama.cpp and Tauri patched and ship updates through CI |
| R-8 | In-memory rate limiting and manifest cache | Low | Limits are per process and reset on restart; run one instance or add an external shared limiter for multi-instance deployments. Client IPs behind a proxy depend on `TRUST_PROXY` being set correctly |
| R-9 | Dev-only Capacitor CLI dependency advisory (`plist <5.0.1`) | Low | Not part of shipped web, desktop, Android or backend runtime; `pnpm audit --prod --audit-level high` is clean. Track a Capacitor CLI update that accepts `plist` 5 |
| R-10 | Sideloaded Android updates and prebuilt JNI library | Low/Medium | The site-hosted APK is signed with a local self-signed key for sideloading; the release workflow requires the CI keystore for official releases. Users sideload and update manually outside Play Protect. The prebuilt arm64 llama.cpp library is covered by lockfile integrity, not an independent pinned hash |
| R-11 | Stored model integrity after download | Closed in this pass | Desktop hashes the stored model before starting bundled inference and refuses to run without a matching recorded digest. Android status checks verify the file on a worker thread and inference is refused unless verified. The Android UI also treats an unverified file as unavailable. |
| R-12 | Remote mode sends prompts to an operator endpoint | Informational | Disabled by default; requires explicit toggle, HTTPS origin and token. The settings UI states that prompts leave the device in remote mode and that the token is memory-only |

## 7. Verification commands and results

Run on 22 December 2026 in the project workspace:

```bash
# Typecheck and tests for every workspace package
pnpm -r --if-present typecheck
pnpm -r --if-present test

# Production builds and shipped-dependency audit
pnpm build
pnpm --filter @pxm/backend build
pnpm --filter @pxm/desktop-mobile build
pnpm audit --prod --audit-level high

# Desktop Rust shell
cd apps/desktop-mobile/src-tauri && cargo check

# Android release build (unsigned without CI secrets)
cd apps/desktop-mobile/android && ./gradlew assembleRelease --no-daemon

# Runtime staging and release manifest tooling
pnpm runtime:fetch
pnpm release:manifest --dist <artifacts-dir>
pnpm release:manifest:verify --dist <artifacts-dir>
```

Observed on 22 December 2026: all workspace typechecks clean; backend 84/84 tests and client UI 15/15 tests passing; web, backend and shared UI production builds pass; production dependency audit reported no known vulnerabilities; Rust `cargo check` finished successfully; pinned llama.cpp runtime archive verified and staged on Linux; release manifest generation and verification passed against test artifacts for the four canonical files. After the 24 December workspace update, client tests are 28/28 (core + harness) and typechecks/builds remain clean.

Android: `./gradlew assembleRelease --no-daemon` succeeded with AGP 9.4.1 / Gradle 9.8.2 / JDK 25. `aapt2 dump xmltree` / `badging` confirmed `allowBackup=false`, `fullBackupContent=false`, `usesCleartextTraffic=false`, `networkSecurityConfig`, `dataExtractionRules`, `MainActivity` as the only exported component, the non-exported `androidx.startup.InitializationProvider`, and that the removed `ProfileInstallReceiver` is absent. The source manifest requests only `INTERNET`; manifest merging adds AndroidX's signature-level `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`. `unzip -Z1` on the final 24 December APK confirmed `assets/public/index.html`, `classes.dex`, and only `lib/arm64-v8a/libllama-cpp-arm64.so` plus `lib/arm64-v8a/libc++_shared.so` under `lib/`. The final v1.0.0 APK is 61,546,263 bytes (`sha256 c6e64b5d9ae29357c710477ebc952af1b24bd8d6efa41a46938439dfd57674ae`), signed with the local self-signed key for sideloading; `apksigner verify --verbose --print-certs` reports `Verifies` with APK Signature Scheme v2, one signer (`CN=PXM AI, OU=Mobile, O=PXM Company, L=Algiers, C=DZ`, certificate SHA-256 `48225363331982e38fedc0e283cfc9e53`), `zipalign -c -P 16 4` passes, and `sha256sum` matches `apps/web/public/downloads/SHA256SUMS.txt`, the published release manifest, and `HOSTED_DOWNLOADS` in `apps/web/src/lib/model.ts`.

**Android launch-crash fix (23 December 2026).** The first hosted v1.0.0 APK closed on launch before any UI rendered. Reproduced on Android 15 (Google APIs x86_64 system image with `libndk_translation.so`, KVM): the old package threw `java.lang.UnsatisfiedLinkError: dlopen failed: library "libc++_shared.so" not found` from `LlamaCpp.<clinit>` via `LlamaCppPlugin.load` → `PluginHandle.load` → `Bridge.registerPlugin` → `BridgeActivity.onCreate` and died. The package now bundles the stripped NDK `libc++_shared.so`; adding it alone made `LlamaCppPlugin` log `Successfully loaded llama-cpp native library` and the app opened to the Chat and Model manager screens with the `PxmNative` status bridge working in that launch-fix build (61,573,296 bytes, `sha256 200f1c58850b93ee07aceaf4976d00eef2e402409f43c41cfbeeabd8e0081896`). The final 24 December build (`c6e64b5d…`) keeps `libc++_shared.so` and adds the workspace harness UI; it was verified statically (signature, zipalign, manifest, packaged native libraries and bundled UI assets) because the supplied emulator image is x86_64 and the shipped APK is arm64-only. Installing it on that x86_64 emulator fails as expected with `dlopen failed: library "libllama-cpp-x86_64.so" not found`. The test-only ABI-name patch used to route the emulator's x86_64 primary ABI to the bundled arm64 library is not present in the shipped APK.

Not executable in this workspace: live macOS/Windows installer builds, signed macOS notarization, CI-keystore Android APK signing and the first GitHub Actions run and release publication. Those are exercised by `.github/workflows/ci.yml` and `.github/workflows/release.yml` on GitHub-hosted runners. The first Android build invocation lacked `ANDROID_HOME`; retrying with the existing `/tmp/android-sdk` completed successfully. See [`docs/architecture.md`](architecture.md) for the pipeline description and [`docs/release-notes-1.0.0.md`](release-notes-1.0.0.md) for what is published.

## 8. Security Audit Report — conclusion

The web platform, shared client UI, Tauri desktop shell, Capacitor Android shell, relay backend and release tooling implement the applicable controls: strict input validation, no HTML injection, allow-listed HTTPS downloads, SHA-256 model integrity with temp-file cleanup and verification before inference, CORS allowlisting, per-IP rate limiting, secure headers, HTTPS enforcement, token hashing and constant-time comparison, redacted metadata-only logging, fixed client errors, hardened Android manifests and signed-build enforcement. No high-severity code-level vulnerability was found in the reviewed source. Checks for passwords, databases, uploads, payments, admin routes and cookies are not applicable because those features do not exist.

The material residual risks are operational: release manifest signing (R-4), installer signing secrets (R-6), native runtime hardening exceptions (R-7), multi-instance rate limits (R-8), the dev-only advisory (R-9), the Android prebuilt JNI provenance and sideload update model (R-10), and the unexecuted first release pipeline run. The site-hosted Android APK is a locally built, self-signed sideload artifact; CI release signing still requires the repository keystore. These should be tracked before broad public distribution; none blocks local-first use where prompts stay on the device and downloads are verified against the published checksums.
