# PXM AI 1.0

The official web platform and cross-platform client ecosystem for **PXM AI 1.0**, a 1.94B-parameter local language model by **Mohamed Said Nadji** at PXM, Algeria.

```bash
ollama run saidpxm/pxm-1.0
```

## Status

| Deliverable | State | Location |
| --- | --- | --- |
| Design tokens and three-theme engine | Built, typechecked, consumed by web and client | `packages/design-tokens` |
| Shared model, download and manifest metadata | Built, Zod-validated, consumed by every app | `packages/model-meta` |
| Official landing, docs and install hub | Built, production build passes; Ollama and Android downloads only; no browser playground | `apps/web` |
| Site-hosted Android APK | Built, signed for sideloading, SHA-256 published | `apps/web/public/downloads` |
| Android client (`.apk`) | Built — shared UI, hardened Capacitor project, `PxmNative` model manager | `apps/desktop-mobile` |
| Relay API and security hardening | Built — Hono + Zod, 80 tests, production audit clean | `packages/backend` |
| Architecture, benchmarks, design, security audit, release notes | Written | `docs/` |

## Install options

The site offers two ways to run PXM 1.0: Ollama and the Android APK.

| Option | Artifact / command | Notes |
| --- | --- | --- |
| Ollama | `ollama run saidpxm/pxm-1.0` | CLI and local runtime; pulls the `~1.3 GB` Q4_K_M build on first run |
| Android 10+ (arm64-v8a) | `PXM-AI-1.0.0-arm64.apk` | Signed Android package for sideloading; on-device llama.cpp runtime |

The website serves the locally built, self-signed Android APK from `apps/web/public/downloads/PXM-AI-1.0.0-arm64.apk` with `SHA256SUMS.txt`. The hosted APK's SHA-256 and size are recorded in `apps/web/src/lib/model.ts` (`HOSTED_DOWNLOADS`).

## Quick start

Requirements: Node.js 20.11+ (CI uses Node 22) and pnpm 12 (built with Node 26 and pnpm 12).

```bash
pnpm install
pnpm dev          # web platform at http://localhost:3000
pnpm build        # production build of the web platform
pnpm start        # serve the production build
pnpm typecheck    # typecheck every workspace package
pnpm test         # run backend and client unit tests
pnpm audit        # production dependency audit
```

### Desktop and Android client

```bash
pnpm --filter @pxm/desktop-mobile dev        # browser preview runtime on http://127.0.0.1:5173
pnpm --filter @pxm/desktop-mobile test       # shared UI tests
pnpm --filter @pxm/desktop-mobile build      # shared UI bundle -> dist/
pnpm runtime:fetch                           # stage pinned llama.cpp runtime for the host
pnpm --filter @pxm/desktop-mobile tauri dev  # native desktop window
```

Native requirements and per-platform commands (NSIS, AppImage, DMG, Gradle `assembleRelease`) are documented in [`apps/desktop-mobile/README.md`](apps/desktop-mobile/README.md).

### Relay backend

```bash
cp packages/backend/.env.example packages/backend/.env   # optional reference; export variables directly
pnpm --filter @pxm/backend dev                           # http://127.0.0.1:8787
pnpm --filter @pxm/backend test                          # 80 tests
```

Remote chat is disabled by default and returns the same `404 NOT_FOUND` envelope as an unknown route while disabled. Configuration is documented in [`packages/backend/README.md`](packages/backend/README.md).

### Release manifest

```bash
pnpm release:manifest --dist path/to/artifacts         # writes release-manifest.json + SHA256SUMS.txt
pnpm release:manifest:verify --dist path/to/artifacts  # re-hashes and validates both files
```

The release tag must match `v1.0.0` in `@pxm/model-meta`. The script resolves the model SHA-256 and byte size from `PXM_MODEL_SHA256`/`PXM_MODEL_SIZE_BYTES` or from the Hugging Face tree API.

## Repository layout

```
pxm-ai/
├── apps/
│   ├── web/                  Next.js 16 + React 19 landing, docs and install hub
│   └── desktop-mobile/       Tauri v2 desktop + Capacitor 9 Android client, shared React UI
├── packages/
│   ├── design-tokens/        Three-theme token CSS and theme helpers
│   ├── model-meta/           Model identity, prompt, limits, downloads and release schemas
│   └── backend/              Hono 4 + Zod 4 relay and metadata API
├── scripts/
│   ├── fetch-llama-runtime.mjs   Pinned llama.cpp runtime staging (SHA-256 verified)
│   └── release-manifest.ts       Release manifest and checksum generator/verifier
├── patches/
│   └── llama-cpp-capacitor@0.1.5.patch   Capacitor 9 / AGP 9 compatibility patch
├── .github/workflows/        CI, reusable desktop/Android builds, release pipeline
├── docs/
│   ├── architecture.md       System design, data flow, build and release pipeline
│   ├── benchmarks.md         Researched figures, source, and provenance rules
│   ├── design-system.md      Theme tokens, typography, and layout rules
│   ├── security-audit.md     Findings, mitigations and residual risks
│   └── release-notes-1.0.0.md  Release publication notes
├── NOTICE                    Model provenance and attribution
└── LICENSE                   MIT (source code)
```

## Environment

| Variable | Where | Default | Purpose |
| --- | --- | --- | --- |
| `PXM_RELEASES_BASE_URL` | Desktop build | `https://github.com/saidpxm/pxm-ai/releases/latest/download` | Compile-time release base URL embedded in the Tauri shell |
| `PXM_MODEL_SHA256`, `PXM_MODEL_SIZE_BYTES` | Release workflow | resolved from Hugging Face | Optional overrides for the model checksum and size in the manifest |
| Backend variables | `packages/backend` | see `.env.example` | CORS allowlist, rate limits, HTTPS enforcement, optional remote chat |

The web app has no required build-time environment variables. GitHub Actions signing secrets are listed in [`apps/desktop-mobile/README.md`](apps/desktop-mobile/README.md) and [`docs/architecture.md`](docs/architecture.md).

## Benchmark provenance

The benchmark section is labelled **PXM 1.0** for the product column, but the figures are the upstream base model Qwen3.5-2B's published scores, not independent runs of PXM 1.0. The comparison columns are the published scores of the real reference models **Qwen3-1.7B** and **Qwen3-4B-2507**. The local Ollama tag confirms the lineage: `ollama show saidpxm/pxm-1.0` reports `parent_model: Qwen3.5-2B.Q4_K_M.gguf`.

Every chart carries a visible provenance note, the full source is in [`docs/benchmarks.md`](docs/benchmarks.md), and `/docs#benchmarks` names the base model, reference models, settings, and retrieval date. Do not remove that disclosure while the numbers remain base-model results. Replace them with measured PXM 1.0 runs when available.

## Brand and design rules

- Flat, solid surfaces. No gradients, glows, orbs, mesh backgrounds, or glass blur.
- Crisp 1px structural borders: `#27272A` in dark themes, `#E4E4E7` in light.
- Three themes: **Obsidian Matte** (default), **Paper Daylight**, **Terminal Monochrome**.
- Typography: Inter for prose, JetBrains Mono for commands, specs, and code.
- Original violet-blade and diamond-ring PXM mark; no third-party assets or trademarks.

See [`docs/design-system.md`](docs/design-system.md) for the full token sheet and [`docs/security-audit.md`](docs/security-audit.md) for the security report.

## License

Source code is MIT licensed. Model weights and upstream-derived components remain subject to their own licenses and notices. See [`NOTICE`](NOTICE).
