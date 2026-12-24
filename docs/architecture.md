# PXM AI 1.0 — architecture

This document describes the built ecosystem: the Phase 1 web platform and the Phase 2 desktop/Android client, relay backend, release tooling and CI.

## 1. System map

```
┌────────────────────────────────────┐        ┌─────────────────────────────────────┐
│ apps/web (Next.js)                 │        │ apps/desktop-mobile                 │
│  landing · docs · install hub      │        │  Tauri v2 desktop (Rust+TS)         │
│  hosted APK + SHA256SUMS.txt       │        │  Capacitor Android (Java+TS)        │
│  command palette · no inference    │        │  shared React 19 workspace UI       │
└───────────────┬────────────────────┘        │  model manager + SHA-256            │
                │ static downloads            └───────┬──────────────┬──────────────┘
                ▼                                    │              │ opt-in HTTPS
  apps/web/public/downloads                          │              ▼
  PXM-AI-1.0.0-arm64.apk + SHA256SUMS.txt            │   ┌──────────────────────────────┐
                                                     │   │ packages/backend (optional)  │
                                                     │   │  Hono 4 + Zod 4 on Node      │
                                                     │   │  metadata · releases ·       │
                                                     │   │  telemetry · remote proxy    │
                                                     │   │  (remote disabled by default)│
                                                     │   └──────────────────────────────┘
                                                     │
                       ┌─────────────────────────────┴─────────────────────────────┐
                       ▼                                                           ▼
         Ollama at 127.0.0.1:11434                                registry.ollama.ai/v2/saidpxm/pxm-1.0
         saidpxm/pxm-1.0 (Qwen3.5-2B derivative)                  PXM-1.0.Q4_K_M.gguf (public blob) +
         or bundled llama-server on loopback                      manifest on GitHub Releases
```

The web platform is static-first and does not run or proxy inference in the browser. The desktop and Android clients run the model locally (Ollama or bundled llama.cpp) and only contact the network for the release manifest, the verified model download, and — if the user explicitly enables it — an operator-run remote relay.

## 2. Workspace layout

```
apps/
  web/                     Next.js 16, React 19, TypeScript, App Router
    src/app/               layout, landing page, docs route, icon
    src/components/        header/palette, theme switcher, benchmarks, install hub
    src/lib/               benchmark data, model/release metadata, hosted downloads, site metadata
  desktop-mobile/          Tauri v2 desktop + Capacitor Android client
    ui/                    shared React 19 renderer and runtime adapters
    src-tauri/             Rust shell, Tauri config, capabilities, icons, resources
    android/               Capacitor 9 Gradle project (applicationId ai.pxm.mobile)
    scripts/               post-sync Android hardening verifier
packages/
  design-tokens/           Three-theme CSS tokens and helpers shared by web and client
  model-meta/              Single source of truth: identity, prompt, limits, downloads, Zod schemas
  backend/                 Hono + Zod relay API (TypeScript, ESM)
scripts/
  release-manifest.ts      Generates/verifies release-manifest.json and SHA256SUMS.txt
  fetch-llama-runtime.mjs  Stages the pinned llama.cpp runtime for desktop builds
patches/
  llama-cpp-capacitor@0.1.5.patch   Capacitor 9 / AGP 9 compatibility patch
.github/workflows/         CI, reusable desktop/Android builds, release pipeline
docs/                      Architecture, benchmarks, design system, security audit, release notes
```

`pnpm-workspace.yaml` includes `apps/*` and `packages/*`. `@pxm/model-meta` is consumed by the web hub, the backend, the client runtimes, the manifest tooling and tests, so artifact names, download hosts, limits and the system prompt cannot drift.

## 3. Web platform (built)

### Rendering

- Next.js App Router. Landing and docs are prerendered and served with `next start` (or a Node hosting adapter).
- Fonts are self-hosted at build time by `next/font/google` (Inter, JetBrains Mono). No runtime font CDN.
- The theme is applied before first paint by a tiny inline script that reads `localStorage["pxm-theme"]` and sets `data-theme` and `color-scheme` on `<html>`. The server renders `data-theme="obsidian"` with `suppressHydrationWarning`; `ThemeSwitcher` syncs state on mount.
- No analytics, no cookies, no accounts.

### Sections

1. **Hero and spec card** — identity, author, specs, install command.
2. **Evaluations** — flat bar groups and a full table comparing PXM 1.0 (Qwen3.5-2B base-model reference scores) with the real reference models Qwen3-1.7B and Qwen3-4B-2507, with a visible provenance note.
3. **Install hub** — two tabs (Ollama and Android) with ARIA tab semantics and keyboard arrows. The Android APK is served from `public/downloads`.
4. **Docs** (`/docs`) — quickstart, model card, benchmark source, security model, FAQ.

### Keyboard model

- `Cmd/Ctrl + K` or `/` opens the command palette.
- `↑` `↓` move, `Enter` runs, `Esc` closes, focus moves to the search input on open.
- Tabs support `←` `→` `Home` `End`.
- Skip link to `#main`; visible `:focus-visible` outlines on every control.

### Install hub configuration

`apps/web/src/lib/model.ts` re-exports model metadata from `@pxm/model-meta` and exposes only the hosted Android APK as a download (`DOWNLOADS`). `HOSTED_DOWNLOADS` records the checksum and byte size of files present under `apps/web/public/downloads`; the APK is served at `/downloads/PXM-AI-1.0.0-arm64.apk` alongside `/downloads/SHA256SUMS.txt`. The install hub offers exactly two paths: Ollama (`ollama run saidpxm/pxm-1.0`) and the Android APK. No desktop installer cards or GGUF tab are shown.

Site artifact:

| Platform | File | Format | Site status |
| --- | --- | --- | --- |
| Android 10+ (arm64-v8a) | `PXM-AI-1.0.0-arm64.apk` | Android package | Hosted static file, signed for sideloading |

## 4. Desktop and Android client (built)

### Shared UI

- React 19 + TypeScript under `apps/desktop-mobile/ui`, consuming `@pxm/design-tokens` and `@pxm/model-meta`; bundled fonts (`@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`); Vite with relative `base: "./"`.
- Workspace: collapsible history sidebar, new chat, markdown/code chat view, editable system prompt in the Chat `Prompt & params` drawer and Settings, temperature/top-p/max-token controls, reset-to-model-defaults, three-theme switcher, model manager view and settings view.
- Harness features:
  - **Skills view and slash commands.** Four built-in skills plus custom skills (up to 24, Zod-validated, editable/enable-able/deletable, restore built-ins). Leading `/id` commands are stripped from the user message and their instructions are appended to that request's system prompt by `composeSystemPrompt`, bounded to 4,000 characters. The composer offers a filtered keyboard-navigable slash menu and skill chips; disabled or unknown commands are not executed.
  - **Subagent.** `buildSubagentRequest` constructs one isolated model call with the user's base prompt, editable subagent instructions, invoked skills, the delegated task and at most 8 recent turns / 6,000 characters of bounded conversation context. The request goes through the same local or remote runtime; the result is persisted with optional `kind: "subagent"` and `task` metadata and rendered as a labelled message with the delegated task. There are no tools, network permissions or repeated autonomous turns.
  - **Fork.** `forkConversation` clones the message prefix up to and including the chosen message into a new conversation with fresh IDs and a bounded title, then selects and persists it. The source conversation is untouched.
- Markdown is parsed by a pure block parser into React nodes. No `dangerouslySetInnerHTML`; raw HTML is displayed as text; links are rendered only for `https:` URLs; code blocks have a copy button.
- Settings, chats and skills persist in `localStorage` under `pxm-client-settings-v1`, `pxm-client-conversations-v1` and `pxm-client-skills-v1`, Zod-validated on read and capped at 50 conversations, 200 messages each and 60,000 characters per message, with 24 skills and per-field skill limits. Subagent fields are optional so existing conversations remain valid. The remote bearer token lives only in React state.
- Runtime selection: Tauri when `__TAURI_INTERNALS__` exists, Capacitor Android when the native platform is reported, otherwise a browser preview runtime that talks to local Ollama for UI development.

### Tauri v2 desktop shell

- **Commands (`src-tauri/src/lib.rs`):** `get_runtime_status`, `fetch_release_manifest`, `download_model`, `verify_model`, `delete_model`, `load_model`, `generate_chat`, `stop_model`. The webview has no filesystem, shell, HTTP or process plugin.
- **Capabilities:** single `default.json` with only `core:default`; `withGlobalTauri: false`, `freezePrototype: true`, asset protocol disabled.
- **CSP (production):** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'`. A separate `devCsp` allows the Vite dev server only.
- **Manifest fetch:** HTTPS GET of `release-manifest.json` from `PXM_RELEASES_BASE_URL` (compile-time env, default GitHub latest release), 8 s timeout, 256 KiB cap, allowlisted hosts and redirect targets only.
- **Model download:** the manifest points at the public Ollama registry blob (`https://registry.ollama.ai/v2/saidpxm/pxm-1.0/blobs/sha256:<digest>`); the source must start with that prefix (or the legacy Hugging Face repository prefix) and stay on the shared HTTPS host allowlist across up to 10 redirects. The file streams to app data `models/PXM-1.0.Q4_K_M.gguf.part` while SHA-256 is computed, with a 2 GiB size ceiling, declared-size checks and progress events on `model://progress`. On mismatch or error the part file is deleted; on success it atomically replaces the previous model. The bundled runtime is stopped before replacing or deleting the model.
- **Bundled inference:** `llama-server` from the pinned llama.cpp release is staged into `src-tauri/resources/llama/` at build time. It is started on a free `127.0.0.1` port (`-m <model> --host 127.0.0.1 --port <port> -c 8192 -t <2–8> -np 1`), polled on `/health`, and queried at `/v1/chat/completions`. Ollama at `127.0.0.1:11434` is preferred when it exposes `saidpxm/pxm-1.0`; otherwise the bundled runtime is used. Both paths are loopback-only with proxy disabled.
- **Chat validation:** roles only `user`/`assistant`, 1–20 messages, content ≤ 4,000 chars each, system prompt ≤ 4,000 chars, temperature 0–1.5, top-p 0.1–1.0, max tokens 16–1024; upstream responses are byte-capped, timed out at 120 s and trimmed to 64,000 characters. The model id is fixed to `saidpxm/pxm-1.0`; `stream:false` and `think:false`.
- **macOS bundle:** hardened runtime with entitlements allowing JIT/unsigned executable memory and disabling library validation so the bundled llama.cpp runtime can load; minimum system version 11.0; CI ad-hoc signs the runtime and app unless a Developer ID certificate is configured.

### Capacitor Android shell

- Capacitor 9 project (`applicationId ai.pxm.mobile`), `minSdk 29`, `compileSdk 37`, `targetSdk 37`, Java 21, AGP 9.4.1, Gradle 9.8.2, `arm64-v8a` only.
- `PxmNativePlugin.java` (registered in `MainActivity`):
  - `getModelStatus` — app-private `files/models/PXM-1.0.Q4_K_M.gguf`.
  - `downloadModel({ url, sha256, sizeBytes })` — pinned Ollama registry blob prefix (or legacy Hugging Face prefix), HTTPS allowlist including `registry.ollama.ai`, redirect re-validation, streaming SHA-256, size enforcement, `.part` cleanup, rename only after verification, `downloadProgress` event with `{ receivedBytes, totalBytes, percent }`.
  - `verifyModel({ sha256 })` — hashes the stored file and reports `verified`, `mismatch` or `missing`.
  - `deleteModel`, `cancelDownload`; cancellation also runs in `handleOnDestroy`.
- `llama-cpp-capacitor` is loaded lazily and uses the prebuilt `libllama-cpp-arm64.so` through JNI (`initLlama`, `completion`, `stopCompletion`, `release`). A pnpm patch removes the plugin's incompatible pinned AGP/CMake build in favour of Capacitor's AGP and the shipped JNI library.
- Hardening: `allowBackup=false`, full backup/data-extraction exclusions, `usesCleartextTraffic=false`, HTTPS-only network security config with system CAs only, WebView restricted to `https://localhost` (`config.xml`), `allowMixedContent=false`, `webContentsDebuggingEnabled=false`, `MainActivity` as the only exported component (AndroidX's exported `ProfileInstallReceiver` is removed with `tools:node="remove"`), no app-defined providers and only the non-exported AndroidX `InitializationProvider` in the merged manifest. `scripts/harden-android.mjs` runs after every `cap sync android` and fails if any of these rules regress. Release builds enable R8 minification and resource shrinking with keep rules for Capacitor, the `PxmNative` plugin and llama.cpp JNI.
- Capacitor's default permissions for camera, location, storage, etc. are not added: the manifest requests only `INTERNET`.

### Offline-first and remote hybrid

- Default mode is 100% local; no chat request is made anywhere unless the user switches to remote mode and provides an HTTPS endpoint and token.
- Remote endpoint input is validated as a bare `https://` origin (no path, query, fragment, credentials, or port other than 443). The client probes `GET /v1/health` (8 s timeout) and sends `POST /v1/chat` (90 s timeout, bounded response) through a runtime adapter. 404 maps to `REMOTE_DISABLED`, 401/403 to `REMOTE_AUTH`, 429 to `REMOTE_RATE_LIMIT`.
- The bearer token is never written to storage or logs.

## 5. Backend (built)

**Stack:** Hono 4.13 + `@hono/node-server` 2 + Zod 4 on Node.js 20+, TypeScript ESM, Vitest. Located in `packages/backend`.

### Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/v1/health` | none | liveness, version, timestamp |
| `GET` | `/v1/model` | none | PXM 1.0 identity, prompt, sampling defaults, GGUF file and fixed source URL |
| `GET` | `/v1/releases/latest` | none | installer list and validated release manifest (cached 60 s; failures cached 15 s) |
| `POST` | `/v1/telemetry/download` | none | strict allowlisted download counter (in-memory aggregate) |
| `POST` | `/v1/chat` | bearer token | optional remote inference proxy; disabled by default, returns the same `404 NOT_FOUND` as an unknown route when disabled |

Success envelope: `{ "data": ..., "meta": { "requestId": "..." } }`. Error envelope: `{ "error": { "code": "...", "message": "...", "fields"?: ["..."] }, "meta": { "requestId": "..." } }`. Error messages are fixed strings in `src/errors.ts`; field lists contain only paths, never values.

### Configuration

All environment values are parsed at boot by `src/config.ts`; invalid or unsafe values stop the process with a message naming only the offending keys. Booleans must be literal `"true"`/`"false"`. CORS origins must be exact origins (`https://host[:port]`) with no wildcards, credentials, paths, queries or fragments; plain HTTP is accepted only for loopback in non-production. `UPSTREAM_URL` must be a bare origin, HTTPS except loopback HTTP. Remote chat requires `REMOTE_CHAT_TOKEN_SHA256` (a 64-character lowercase hex digest; the plaintext token is never configured or stored) and, in production, non-empty `CORS_ORIGINS`. See `packages/backend/.env.example`.

### Hardening

- Zod `.strict()` schemas on every body; unknown fields, wrong content types, oversized bodies and unsupported methods are rejected without echoing internals.
- Exact-origin CORS allowlist; preflights from unknown origins are rejected; `Vary: Origin` is set on allowed responses.
- Per-IP fixed-window rate limits for general, telemetry and chat traffic; buckets are keyed by salted SHA-256 of the address, not the raw IP; stricter route-level `RateLimit-*` headers are preserved; `429` responses include `Retry-After`.
- HTTPS enforcement (direct TLS or trusted proxy `X-Forwarded-Proto`, with plain HTTP allowed only for private-network health probes).
- Security headers: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy` denying camera/microphone/geolocation/payment/USB, COOP/CORP `same-origin`, `Cache-Control: no-store`, HSTS on HTTPS requests, `X-Request-Id`.
- Remote chat: bearer SHA-256 compared in constant time; only user/assistant messages accepted (no client system role), combined content cap, last message must be user; server fixes model id, `stream:false`, `think:false`, `top_k:20`; upstream body is capped and parsed, only assistant text is returned; upstream concurrency is limited; timeouts map to fixed `504`/`502`/`503` errors.
- Logs contain request metadata only; error handlers log only the error class name, never messages or stacks.

## 6. CI and release pipeline

### Workflows

| Workflow | Trigger | Jobs |
| --- | --- | --- |
| `.github/workflows/ci.yml` | push to `main`, pull requests | `web-backend-packages` (typecheck, unit tests, web/backend/UI builds, production dependency audit, AppImage-only guard); calls `_desktop.yml` and `_android.yml` |
| `.github/workflows/_desktop.yml` | reusable | Matrix: `windows-latest` → NSIS, `ubuntu-22.04` → AppImage, `macos-latest` → `aarch64-apple-darwin` DMG |
| `.github/workflows/_android.yml` | reusable | `ubuntu-latest`: Node build, `cap sync`, hardening verification, Gradle `assembleRelease`, APK verification and upload |
| `.github/workflows/release.yml` | tag `v*` or manual tag input | Signed Android build (fails without keystore), desktop builds, manifest generation/verification, provenance attestations, GitHub Release publication |

### Desktop build steps

1. Install workspace dependencies from the frozen lockfile.
2. Run `pnpm runtime:fetch`: downloads the pinned `ggml-org/llama.cpp` release `b13603` archive for the platform, verifies its pinned SHA-256, and copies `llama-server`, its shared libraries and license into `src-tauri/resources/llama/`. On Windows the MSVC runtime DLLs are bundled too.
3. On macOS, ad-hoc sign each bundled runtime binary/dylib (`codesign --force --sign -`) and verify `llama-server`.
4. Run `tauri build --ci --bundles nsis|appimage|dmg` (with `--target aarch64-apple-darwin` on macOS). `beforeBuildCommand` runs the UI typecheck and Vite build.
5. Collect the installer under its canonical `PXM-AI-1.0.0-*` file name. The Linux job extracts the AppImage to verify its contents and fails on any Debian package. The macOS job runs `hdiutil verify`. The Windows job fails if any non-NSIS bundle appeared, then signs with Authenticode when `WINDOWS_CERTIFICATE_PFX_BASE64`/`WINDOWS_CERTIFICATE_PASSWORD` are configured.
6. Upload the installer as an Actions artifact.

Signing secrets: Apple (`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, optional notarization `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`), Windows (`WINDOWS_CERTIFICATE_PFX_BASE64`, `WINDOWS_CERTIFICATE_PASSWORD`), Android (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`). Without Apple secrets the app is ad-hoc signed; without the Windows certificate the installer is unsigned and the job warns. The release workflow refuses to publish an unsigned Android APK.

### Android build steps

1. JDK 21 + Android SDK platform `37.0`, build-tools `37.0.0`, platform-tools.
2. Build the shared UI, run `cap sync android` and the hardening verifier.
3. Decode the keystore secret into `$RUNNER_TEMP` when configured; CI builds an unsigned release APK when no keystore exists; the release workflow requires one.
4. `./gradlew assembleRelease` (R8 + resource shrinking), verify the APK signature with `apksigner`, assert `arm64-v8a` only, bundled UI and `libllama-cpp-arm64.so` present, and upload.

### Manifest and publication

1. `release.yml` downloads the four artifacts into `release-artifacts/` and rejects anything other than the four canonical files.
2. `pnpm release:manifest` (`scripts/release-manifest.ts`) hashes every artifact, resolves the model SHA-256 and size from `PXM_MODEL_SHA256`/`PXM_MODEL_SIZE_BYTES` repository variables or from the Ollama registry manifest (`registry.ollama.ai/v2/saidpxm/pxm-1.0/manifests/latest`), validates against `ReleaseManifestSchema`, and writes `release-manifest.json` and `SHA256SUMS.txt`. The tag must equal `v1.0.0` (the version in `@pxm/model-meta`) so artifact names and manifest cannot diverge.
3. `pnpm release:manifest:verify` re-hashes the files and checks the manifest and checksum file agree.
4. `actions/attest-build-provenance` attaches GitHub OIDC build provenance to all six files (installers, APK, manifest, checksums).
5. `gh release create` publishes the release (or `gh release upload --clobber` updates an existing one) with notes from `docs/release-notes-1.0.0.md`.

## 7. Data flow and trust boundaries

| Boundary | Trust | Control |
| --- | --- | --- |
| Browser → static site and downloads | untrusted network | CSP with `connect-src 'self'`; no inference or third-party origins; hosted APK checksum published in `SHA256SUMS.txt` |
| Webview → native shell | renderer is untrusted | strict CSP, frozen prototype, no global Tauri, `core:default` only, allowlisted commands with server-side validation |
| Client → manifest host | untrusted network | HTTPS-only, allowlisted hosts across redirects, bounded fetch, Zod schema validation |
| Client → model host | untrusted until verified | pinned repository prefix, allowlisted HTTPS redirects, size ceiling, streaming SHA-256 compared to manifest before use |
| Bundled runtime | local process | loopback-only binding on an ephemeral port, no shell interpolation, fixed arguments, killed on exit/replace/delete |
| Client → backend | untrusted network | HTTPS-only endpoint validation, bearer token in memory, strict schema, rate limits, uniform errors |
| Backend → upstream inference | server-controlled only | fixed origin from env, HTTPS except loopback, server-fixed model and options, timeout, byte cap, concurrency cap |
| CI → release | build identity | frozen lockfile, pinned llama.cpp checksums, signed Android APK, optional Apple/Windows signing, checksum manifest, OIDC provenance attestations |

## 8. Locked decisions

- Model: `saidpxm/pxm-1.0`, distributed via Ollama (`ollama run saidpxm/pxm-1.0`) and the public registry blob at `registry.ollama.ai/v2/saidpxm/pxm-1.0`; primary release repository `github.com/saidpxm/pxm-ai`, published as a GitHub Release named by tag `v1.0.0`. Legacy Hugging Face download prefixes stay allowlisted for compatibility.
- Benchmark figures are upstream base-model reference scores (Qwen3.5-2B lineage), not independent PXM 1.0 runs; comparison columns show the published scores of real reference models Qwen3-1.7B and Qwen3-4B-2507. The disclosure stays visible until measured PXM 1.0 evaluations replace it.
- Client stack: Tauri v2 desktop + Capacitor Android sharing one React 19/TypeScript UI; built-in model manager; Ollama preferred, bundled llama.cpp fallback; offline-first with opt-in HTTPS remote mode.
- Backend stack: Hono 4 + Zod 4 on Node.js; remote chat disabled by default.
- Artifacts: the site offers Ollama and the Android `.apk` (hosted as a static download). The shared release metadata defines Windows NSIS `.exe`, Linux `.AppImage`, macOS `.dmg` (Apple silicon) and Android `.apk` slots for CI; the install hub does not expose desktop installers.
- Design: flat surfaces, 1px borders, no gradients/glows/orbs/blur, original violet-blade and diamond-ring PXM mark, Inter + JetBrains Mono, three themes.
- Package discovery and supply-chain policy: `pnpm-workspace.yaml` pins allowed build scripts and release-age exceptions; `patches/` carries the Capacitor 9 compatibility patch.

See [`security-audit.md`](security-audit.md) for findings and residual risks.
