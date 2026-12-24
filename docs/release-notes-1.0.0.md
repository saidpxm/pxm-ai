# PXM AI 1.0 — release notes

**Release date:** 2026-12-22
**Updated:** 2026-12-24 (Android APK and workspace features)
**Model:** `saidpxm/pxm-1.0` (`PXM-1.0.Q4_K_M.gguf`, Q4_K_M, 1.94B parameters, ~1.3 GB)

PXM AI 1.0 is a private, local-first AI workspace by Mohamed Said Nadji at PXM Company, Algeria. This release provides Ollama and Android installation paths, the shared metadata package, and the optional relay backend.

## Downloads

The website offers two ways to run PXM 1.0:

| Option | Command / file | Notes |
| --- | --- | --- |
| Ollama | `ollama run saidpxm/pxm-1.0` | Pulls the ~1.3 GB Q4_K_M build on first run |
| Android 10+ (arm64-v8a) | `PXM-AI-1.0.0-arm64.apk` | Sideload; on-device llama.cpp runtime |

The site links `/downloads/PXM-AI-1.0.0-arm64.apk`, which redirects (`302`) to the GitHub Release `v1.0.0` asset. The release also carries `release-manifest.json` and `SHA256SUMS.txt`, mirrored on the website under `/downloads/`. Verify a download before installing:

```bash
sha256sum -c SHA256SUMS.txt
```

Current APK: **61,546,263 bytes**, SHA-256 `c6e64b5d9ae29357c710477ebc952af1b24bd8d6efa41a46938439dfd57674ae`.

The model is not bundled in the APK. On first run the app fetches `release-manifest.json` from the GitHub Release, then downloads `PXM-1.0.Q4_K_M.gguf` from the public Ollama registry blob (`https://registry.ollama.ai/v2/saidpxm/pxm-1.0/blobs/sha256:341066f246d881afbc423fbb167d05a3fbee614b15b275a8860313562e345752`), streams it to app-private storage while hashing, and accepts it only if both size (1,322,976,192 bytes) and SHA-256 match the manifest.

## What is included

- **Android (Capacitor):** React 19 workspace UI with a native `PxmNative` model downloader/verifier and an embedded arm64 llama.cpp runtime.
- **Workspace harness:**
  - **Editable system prompt** directly in the Chat header's `Prompt & params` drawer and in Settings, with a live character counter, non-empty/4,000-character validation, local persistence, and Restore default.
  - **Skills:** `/reviewer`, `/translator`, `/tutor` and `/planner` built in, plus custom skills in the Skills view (create, edit, enable/disable, delete, restore built-ins). Type `/` to filter and insert a skill, tap a skill chip, or combine leading commands such as `/reviewer /tutor review this`. Invoked skills are appended only to that request's system prompt within the 4,000-character budget.
  - **Subagent:** delegate a task from the Chat header. It makes one separate model call with its own instructions and up to 8 recent messages / 6,000 characters of context, then stores the reply as a labelled `SUBAGENT` message with the delegated task. It uses the same local runtime (or opt-in remote endpoint), has no tools, network access or background execution, and is not an autonomous agent loop.
  - **Fork:** fork any conversation from a chosen message into a new chat containing the prefix up to and including that message, leaving the original conversation unchanged.
- **Ollama:** run the model locally on Linux, macOS or Windows with `ollama run saidpxm/pxm-1.0`. Ollama listens on `127.0.0.1:11434` by default.
- **Inference:** Ollama serves the model locally on desktop; Android runs llama.cpp on-device. By default nothing leaves the device.
- **Opt-in remote mode:** clients may connect to your own HTTPS relay endpoint (for example `packages/backend`). Remote chat is disabled by default on the server and the bearer token is held only in memory.
- **Web platform:** landing page, documentation and install hub at `apps/web` (no browser playground). The install hub offers Ollama and the Android APK, with `SHA256SUMS.txt`.
- **Relay backend:** Hono + Zod API (`/v1/health`, `/v1/model`, `/v1/releases/latest`, `/v1/telemetry/download`, optional `/v1/chat`) with strict schemas, exact-origin CORS, per-IP rate limiting, security headers and non-technical error envelopes.
- **Supply chain:** the hosted Android APK is built from this source tree and signed with a local self-signed key for sideloading; its SHA-256 is published in `SHA256SUMS.txt` and `release-manifest.json`. CI signing secrets and the release workflow remain available for future release builds.

## Verification

- The Android APK is signed for sideloading; `apksigner verify --print-certs PXM-AI-1.0.0-arm64.apk` shows the signer. Verify the download against `SHA256SUMS.txt` before installing.
- The latest release serves all three assets: the APK, `release-manifest.json`, and `SHA256SUMS.txt`.
- The site's install hub offers only Ollama and the Android APK; no Windows, Linux or macOS installer is offered for download.

## Benchmark provenance

Benchmark figures shown on the website and in the docs are upstream base-model reference scores (Qwen3.5-2B lineage), **not** independent PXM 1.0 evaluation runs. See `docs/benchmarks.md` for sources and planned measured evaluations.

## Runtime requirements

- Ollama on Linux, macOS or Windows with 8 GB RAM recommended and about 1.3 GB of free disk space for the model.
- Android 10 or newer on arm64 (physical arm64 device); allow installation from the file manager or browser you use to sideload.

## Known limitations

- The site offers only Ollama and the Android APK; no desktop or GGUF downloads are offered in the install hub.
- This release is sideloaded; no Play Store listing is published.
- Only the English website and client interface copy ships in this release; the model itself supports 200+ languages.
- Remote chat requires an operator-run backend; PXM does not host a public inference relay.
- Skills are stored locally on the device as text instructions, not executable code. Subagents are single isolated calls without tools or autonomous planning. Fork copies messages locally; it does not create a server-side branch.
- The Android APK contains arm64 native libraries only.

## Updated Android build (24 December 2026)

- **Workspace features:** added the editable system prompt in Chat, Skills view and `/` composer commands, subagent delegation, and message-level conversation fork. All new data stays in local storage and existing conversations remain readable.
- **Model download fixed:** `release-manifest.json` is now published on the GitHub Release and the site. The manifest and downloader point at the public Ollama registry blob instead of the private Hugging Face repository. `registry.ollama.ai` is in the desktop and Android HTTPS allowlists alongside the legacy Hugging Face prefixes.
- **APK checksum:** 61,546,263 bytes, SHA-256 `c6e64b5d9ae29357c710477ebc952af1b24bd8d6efa41a46938439dfd57674ae`. It is zipaligned with `-P 16`, v2-signed with the local self-signed sideload key, and bundles `libllama-cpp-arm64.so` plus the stripped NDK `libc++_shared.so`. If an older installed v1.0.0 build reports a signature mismatch, uninstall it before installing this APK.
- **Launch crash:** the original v1.0.0 APK failed before rendering because `libc++_shared.so` was missing; this build includes it. See `docs/security-audit.md` for the reproduction and checks.
