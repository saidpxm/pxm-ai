# PXM AI 1.0 — release notes

**Release date:** 2026-12-22
**Model:** `saidpxm/pxm-1.0` (`PXM-1.0.Q4_K_M.gguf`, Q4_K_M, 1.94B parameters, ~1.3 GB)

PXM AI 1.0 is a private, local-first AI workspace by Mohamed Said Nadji at PXM Company, Algeria. This release provides Ollama and Android installation paths, the shared metadata package, and the optional relay backend.

## Downloads

The website offers two ways to run PXM 1.0:

| Option | Command / file | Notes |
| --- | --- | --- |
| Ollama | `ollama run saidpxm/pxm-1.0` | Pulls the ~1.3 GB Q4_K_M build on first run |
| Android 10+ (arm64-v8a) | `PXM-AI-1.0.0-arm64.apk` | Sideload; on-device llama.cpp runtime |

The website hosts the locally built, self-signed Android APK at `/downloads/PXM-AI-1.0.0-arm64.apk` with `SHA256SUMS.txt`. Verify a download before installing:

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
```

The model is not bundled in the APK. On first run the Android app downloads `PXM-1.0.Q4_K_M.gguf` from `https://huggingface.co/saidpxm/pxm-1.0/resolve/`, streams it to app-private storage while hashing, and accepts it only if both size and SHA-256 match `release-manifest.json`.

## What is included

- **Android (Capacitor):** React 19 workspace UI with a native `PxmNative` model downloader/verifier and an embedded arm64 llama.cpp runtime.
- **Ollama:** run the model locally on Linux, macOS or Windows with `ollama run saidpxm/pxm-1.0`. Ollama listens on `127.0.0.1:11434` by default.
- **Inference:** Ollama serves the model locally on desktop; Android runs llama.cpp on-device. By default nothing leaves the device.
- **Opt-in remote mode:** clients may connect to your own HTTPS relay endpoint (for example `packages/backend`). Remote chat is disabled by default on the server and the bearer token is held only in memory.
- **Web platform:** landing page, documentation and install hub at `apps/web` (no browser playground). The install hub offers Ollama and the Android APK, with `SHA256SUMS.txt`.
- **Relay backend:** Hono + Zod API (`/v1/health`, `/v1/model`, `/v1/releases/latest`, `/v1/telemetry/download`, optional `/v1/chat`) with strict schemas, exact-origin CORS, per-IP rate limiting, security headers and non-technical error envelopes.
- **Supply chain:** the hosted Android APK is built from this source tree and signed with a local self-signed key for sideloading; its SHA-256 is published in `SHA256SUMS.txt`. CI signing secrets and the release workflow remain available for future release builds.

## Verification

- The Android APK is signed for sideloading; `apksigner verify --print-certs PXM-AI-1.0.0-arm64.apk` shows the signer. Verify the download against `SHA256SUMS.txt` before installing.
- The site's install hub offers only Ollama and the Android APK; no Windows, Linux or macOS installer is offered for download.

## Benchmark provenance

Benchmark figures shown on the website and in the docs are upstream base-model reference scores (Qwen3.5-2B lineage), **not** independent PXM 1.0 evaluation runs. See `docs/benchmarks.md` for sources and planned measured evaluations.

## Runtime requirements

- Ollama on Linux, macOS or Windows with 8 GB RAM recommended and about 1.3 GB of free disk space for the model.
- Android 10 or newer on arm64; allow installation from the file manager or browser you use to sideload.

## Known limitations

- The site offers only Ollama and the Android APK; no desktop or GGUF downloads are offered in the install hub.
- This release is sideloaded; no Play Store listing is published.
- Only the English website and client interface copy ships in this release; the model itself supports 200+ languages.
- Remote chat requires an operator-run backend; PXM does not host a public inference relay.
- **Android launch fix (rebuilt APK):** the earlier v1.0.0 APK crashed before the UI rendered because Capacitor loaded `LlamaCppPlugin` at startup and the bundled `libllama-cpp-arm64.so` needs `libc++_shared.so`, which was not packaged. This build bundles the stripped Android NDK `libc++_shared.so` in `lib/arm64-v8a/`. The APK was re-signed with a new local self-signed key, so uninstall any earlier v1.0.0 build before installing this one. Verify the new checksum (`sha256 200f1c58…1896`, 61,573,296 bytes) in `SHA256SUMS.txt`.
- **Android on-device model download:** the app fetches `release-manifest.json` from the GitHub Release and downloads `PXM-1.0.Q4_K_M.gguf` from `https://huggingface.co/saidpxm/pxm-1.0/resolve/`. As of this build those assets are not publicly available (the release has no manifest asset and the Hugging Face repository returns 401), so the Model tab shows "manifest could not be reached"; the app itself opens and runs normally.
