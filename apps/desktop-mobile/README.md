# apps/desktop-mobile

Desktop and Android client for **PXM AI 1.0**: one React 19 + TypeScript workspace UI shared by a Tauri v2 desktop shell and a Capacitor Android shell.

| Platform | Shell | Artifact |
| --- | --- | --- |
| Windows 10 22H2+ (x64) | Tauri v2 (Rust) | `PXM-AI-1.0.0-x64-setup.exe` (NSIS, per-user) |
| Linux (x86_64, glibc 2.31+) | Tauri v2 (Rust) | `PXM-AI-1.0.0-x86_64.AppImage` |
| macOS 11+ (Apple silicon) | Tauri v2 (Rust) | `PXM-AI-1.0.0-aarch64.dmg` |
| Android 10+ (arm64-v8a) | Capacitor 9 | `PXM-AI-1.0.0-arm64.apk` |

Linux is published exclusively as an AppImage.

## Layout

```
apps/desktop-mobile/
├── ui/                        shared renderer (React 19, no privileged APIs)
│   ├── App.tsx                workspace: sidebar, chat, model manager, settings
│   ├── styles.css             flat theme surfaces driven by @pxm/design-tokens
│   ├── components/            Markdown, Sidebar, ChatView, ModelView, SettingsView, …
│   └── lib/
│       ├── runtime.ts         runtime contract + platform detection
│       ├── runtimes/          tauri.ts · android.ts · web.ts (browser preview)
│       ├── manifest.ts        ReleaseManifestSchema validation over HTTP/commands
│       ├── remote.ts          HTTPS-only remote endpoint validation + relay client
│       ├── storage.ts         Zod-validated localStorage with strict caps
│       ├── history.ts         token/history budgeting, titles and conversation fork
│       ├── skills.ts          built-in/custom skills, slash parsing and prompt budgeting
│       ├── subagent.ts        isolated bounded subagent request builder
│       └── errors.ts          non-technical error mapping
├── src-tauri/
│   ├── src/lib.rs             Tauri commands: manifest, download, verify, delete, chat
│   ├── src/main.rs            binary entry point
│   ├── tauri.conf.json        strict CSP, frozen prototype, bundle targets
│   ├── capabilities/          core:default only — no fs/shell/http/process plugins
│   ├── Entitlements.plist     hardened-runtime entitlements for the bundled runtime
│   └── resources/             THIRD_PARTY_NOTICES.txt + llama/ runtime staged by CI
├── android/                   Capacitor Android project (applicationId ai.pxm.mobile)
│   └── app/src/main/java/ai/pxm/mobile/
│       ├── MainActivity.java      registers PxmNativePlugin
│       └── PxmNativePlugin.java   HTTPS + size + SHA-256 enforced model downloader
├── scripts/harden-android.mjs re-applies WebView/config hardening after `cap sync`
├── capacitor.config.ts        HTTPS WebView scheme, no cleartext, no debugging
└── vite.config.ts             relative base, dist/ output
```

## Shared workspace UI

- **Sidebar:** collapsible chat history, new chat, active model status, platform badge, theme switcher.
- **Chat:** distraction-free markdown/code stream rendered by a pure parser into React nodes (`Markdown.tsx`). There is no `dangerouslySetInnerHTML`; raw HTML in a reply is shown as text. Links are allowed only for `https:` URLs. Code blocks have a copy button.
- **Prompt and sampling:** the system prompt is editable from the Chat header's `Prompt & params` drawer and from Settings (4,000-character cap, non-empty validation, save confirmation, Restore default), and is shown on the empty chat screen with an Edit shortcut. Temperature (0–1.5), top-p (0.1–1.0) and max tokens (16–1024) restore to the PXM 1.0 defaults from `@pxm/model-meta`.
- **Skills:** a dedicated Skills view lists four built-in skills and supports creating, editing, enabling/disabling, deleting and restoring them (up to 24 skills; name 40 chars, description 140, instructions 1,500). Type `/` in the composer for a keyboard-navigable filter menu, tap a skill chip, or type leading commands such as `/reviewer /tutor review this`. Invoked skills are appended to that request's system prompt inside the 4,000-character budget; disabled skills cannot be invoked.
- **Subagent:** the Chat header's Subagent button opens a drawer for a task and editable subagent instructions. The run is one separate model call through the same local or remote runtime, with its own system prompt and up to 8 recent turns / 6,000 characters of context. The reply is stored with `kind: "subagent"` and the delegated task and appears as a labelled `SUBAGENT` message. It has no tools, network access or autonomous loop.
- **Fork:** every message has a Fork action that creates a new conversation from the message prefix (new IDs, bounded title), selects it and persists it; the original conversation is unchanged.
- **Themes:** Obsidian Matte, Paper Daylight and Terminal Monochrome from `@pxm/design-tokens`; Inter Variable for prose, JetBrains Mono Variable for code.
- **Local storage:** `localStorage` only (`pxm-client-settings-v1`, `pxm-client-conversations-v1`, `pxm-client-skills-v1`), Zod-validated on read, with 50 conversations, 200 messages each, 60,000 characters per message, and strict skill limits. Subagent `kind`/`task` fields are optional for compatibility with existing stored conversations, and corrupt values fall back to defaults. The remote token is never persisted.
- **Remote mode (opt-in):** the endpoint must be a bare `https://` origin (no path, query, fragment, credentials or non-443 port). `GET /v1/health` is probed before use, chat goes to `POST /v1/chat` with a bearer token held in React state, 90 s timeout and bounded responses. 404/401/429 map to fixed non-technical messages.

## Desktop runtime (Tauri v2)

The webview holds no filesystem, shell or network capabilities. `tauri.conf.json` sets:

- `withGlobalTauri: false`, `freezePrototype: true`, asset protocol disabled.
- Production CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'`.
- One capability (`default.json`) with only `core:default`.
- Bundle targets: `nsis`, `appimage`, `dmg`. Resources: `resources/*`.

`src-tauri/src/lib.rs` registers eight commands:

| Command | Behaviour |
| --- | --- |
| `get_runtime_status` | Reports model presence/size/path and whether Ollama or the bundled runtime is available. |
| `fetch_release_manifest` | Fetches `release-manifest.json` over HTTPS from `PXM_RELEASES_BASE_URL` (default `https://github.com/saidpxm/pxm-ai/releases/latest/download`), 8 s timeout, 256 KiB cap, allowlisted hosts and redirects only. |
| `download_model` | Downloads the GGUF into app data (`models/PXM-1.0.Q4_K_M.gguf.part`), hashing while streaming, enforcing the manifest size (≤ 2 GiB) and SHA-256. Mismatch removes the temp file. The previous model is replaced only after verification. Emits `model://progress` (`phase`, `receivedBytes`, `totalBytes`, `percent`). |
| `verify_model` | Re-hashes the stored file and returns `verified`, `mismatch` or `missing` with non-technical text. |
| `delete_model` | Stops the bundled runtime, then removes the stored model and any `.part` file. |
| `load_model` | Starts the bundled runtime (used by tests/tools); normal chat starts it on demand. |
| `generate_chat` | Validates roles (`user`/`assistant` only), content length, message count, temperature, top-p and token bounds; prefers Ollama `/api/chat` with the fixed model `saidpxm/pxm-1.0` (`stream:false`, `think:false`), falls back to the bundled `llama-server` OpenAI-compatible endpoint. 120 s timeout, 4 MiB response cap, output trimmed to 64,000 characters. |
| `stop_model` | Stops the bundled runtime. |

Download safety:

- Source must start with the Ollama registry blob prefix `https://registry.ollama.ai/v2/saidpxm/pxm-1.0/blobs/sha256:` (or the legacy Hugging Face prefix `https://huggingface.co/saidpxm/pxm-1.0/resolve/`), use HTTPS on port 443 with no credentials, and stay on the shared host allowlist across redirects (max 10).
- The download and delete paths share an async mutex; the sidecar is stopped before replacing or removing a model.
- The bundled runtime is killed on `RunEvent::Exit`.

### Inference engines

1. **Ollama:** `http://127.0.0.1:11434` (loopback only, proxy disabled). `GET /api/tags` must list `saidpxm/pxm-1.0` or a `saidpxm/pxm-1.0:*` tag.
2. **Bundled llama.cpp:** `llama-server` is looked up in the resource directories (`resources/llama`, `resources`, `llama`, resource root), beside the executable, and in app data `bin`. If the model is present, it is started on a free `127.0.0.1` port with `-m <model> --host 127.0.0.1 --port <port> -c 8192 -t <2–8> -np 1`, polled on `/health`, and used through `/v1/chat/completions` with `enable_thinking:false`.

On Android, inference uses the prebuilt `libllama-cpp-arm64.so` bundled by `llama-cpp-capacitor` through JNI (`initLlama`, `completion`, `stopCompletion`, `release`).

### Runtime staging

Run `pnpm runtime:fetch` from the repository root. It downloads the pinned llama.cpp release `b13603` for the host platform, verifies its pinned SHA-256, and copies `llama-server` plus its shared libraries and license into `src-tauri/resources/llama/`. The directory is generated and git-ignored; CI stages it before `tauri build`. On Windows the MSVC runtime DLLs are bundled as well.

Linux binaries link against common system libraries (`libstdc++`, `libgomp`, OpenSSL 3, zlib, zstd, brotli); the AppImage relies on the distribution's WebKitGTK 4.1. macOS libraries are ad-hoc signed before bundling; an Apple Developer ID certificate enables normal signing and notarization.

## Android runtime (Capacitor)

- `ui/lib/runtimes/android.ts` registers the `PxmNative` Capacitor plugin and dynamically imports `llama-cpp-capacitor`.
- `PxmNativePlugin.java`:
  - `getModelStatus` → `{ present, sizeBytes, filePath }` in app-private `files/models/`.
  - `downloadModel({ url, sha256, sizeBytes })` → background thread, pinned-prefix (Ollama registry blob or legacy Hugging Face) + allowlist URL check, HTTPS only, redirects re-validated (max 6), streaming SHA-256, enforced size, `.part` cleanup on failure/cancel, rename only after SHA-256 matches. Emits `downloadProgress` `{ receivedBytes, totalBytes, percent }`.
  - `verifyModel({ sha256 })` → `{ status, actual, sizeBytes }`.
  - `deleteModel`, `cancelDownload`; active downloads are cancelled in `handleOnDestroy`.
- `android/app/src/main/AndroidManifest.xml`: `allowBackup=false`, `dataExtractionRules`, `usesCleartextTraffic=false`, `networkSecurityConfig`, `MainActivity` is the only exported component; no FileProvider or app-defined components, and AndroidX's exported `ProfileInstallReceiver` is removed during manifest merge. The merged manifest's only provider is the non-exported AndroidX `InitializationProvider`.
- `res/xml/network_security_config.xml`: cleartext forbidden, system CAs only.
- `res/xml/config.xml`: WebView limited to `https://localhost` (Capacitor serves bundled assets on the HTTPS scheme).
- `capacitor.config.ts`: `androidScheme: "https"`, `cleartext: false`, `allowMixedContent: false`, `webContentsDebuggingEnabled: false`.
- `scripts/harden-android.mjs` runs after every `cap sync android` and fails the build if the manifest loses a hardening flag, declares a provider, or if `config.xml` is not restricted.
- `minSdkVersion = 29` (Android 10), `compileSdkVersion = 37`, `targetSdkVersion = 37`, Java 21, AGP 9.4.1, Gradle 9.8.2, `arm64-v8a` only. Release builds enable R8 minification and resource shrinking.
- `patches/llama-cpp-capacitor@0.1.5.patch` (root `patches/`, applied by pnpm) removes the plugin's incompatible pinned AGP/CMake build and lets Capacitor 9's AGP package the prebuilt arm64 JNI library in `jniLibs`.
- `android/app/src/main/jniLibs/arm64-v8a/libc++_shared.so` is the stripped Android NDK C++ runtime required by `libllama-cpp-arm64.so` (`DT_NEEDED: libc++_shared.so`). Capacitor instantiates `LlamaCppPlugin` during startup, so the library must be packaged or the app throws `UnsatisfiedLinkError` before the UI renders. `harden-android.mjs` fails the build if it is missing and CI verifies every non-system `DT_NEEDED` dependency is present in the APK. See `jniLibs/README.md` for provenance and license.

## Commands

Run from the repository root unless noted. Requires Node.js 20.11+ and pnpm 12 (built with Node 26).

```bash
pnpm install --frozen-lockfile

# Shared UI
pnpm --filter @pxm/desktop-mobile dev        # browser preview runtime at http://127.0.0.1:5173
pnpm --filter @pxm/desktop-mobile test       # Vitest unit tests (core + harness features)
pnpm --filter @pxm/desktop-mobile typecheck
pnpm --filter @pxm/desktop-mobile build      # tsc + vite build -> dist/

# Desktop (Tauri needs Rust stable and platform toolchain)
pnpm runtime:fetch
pnpm --filter @pxm/desktop-mobile tauri dev
pnpm --filter @pxm/desktop-mobile tauri build --bundles nsis      # Windows
pnpm --filter @pxm/desktop-mobile tauri build --bundles appimage  # Linux
pnpm --filter @pxm/desktop-mobile tauri build --bundles dmg --target aarch64-apple-darwin  # macOS

# Android (needs JDK 21 + Android SDK platform 37.0 + build-tools 37.0.0)
pnpm --filter @pxm/desktop-mobile build
pnpm --filter @pxm/desktop-mobile android:sync
cd apps/desktop-mobile/android && ./gradlew assembleRelease
```

The browser preview runtime (`ui/lib/runtimes/web.ts`) talks to Ollama at `http://localhost:11434` for UI development only; it performs no native download or verification. Native builds always use the Tauri or Android runtime.

### Signing and secrets

All signing material lives in GitHub Actions secrets; nothing is stored in the repository.

| Secret | Used by |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Android release signing. The release workflow requires these; CI builds an unsigned APK for verification only. |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | macOS Developer ID signing and optional notarization. Without them CI ad-hoc signs (`APPLE_SIGNING_IDENTITY="-"`). |
| `WINDOWS_CERTIFICATE_PFX_BASE64`, `WINDOWS_CERTIFICATE_PASSWORD` | Optional Authenticode signing of the NSIS installer. Without them the installer is unsigned and CI emits a warning. |

Release pipelines live in `.github/workflows/` (`_desktop.yml`, `_android.yml`, `ci.yml`, `release.yml`) and are documented in [`docs/architecture.md`](../../docs/architecture.md) and [`docs/security-audit.md`](../../docs/security-audit.md).

## Security notes

See [`docs/security-audit.md`](../../docs/security-audit.md) for the full report, residual risks and verification commands.
