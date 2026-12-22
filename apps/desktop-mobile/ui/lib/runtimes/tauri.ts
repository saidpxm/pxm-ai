import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { MODEL, SHA256_HEX, type ReleaseManifest } from "@pxm/model-meta";
import { RuntimeError, nativeError } from "../errors";
import { parseManifest } from "../manifest";
import { remoteChat } from "../remote";
import {
  type ChatContext,
  type ChatRequestPayload,
  type ChatResult,
  type DownloadProgress,
  type DownloadResult,
  type Runtime,
  type RuntimeStatus,
  type VerifyResult,
} from "../runtime";

/**
 * Tauri v2 desktop runtime. All file, network and process work happens in the
 * Rust shell through these typed commands; the webview only ever holds a
 * renderer. The shell owns app-private paths, the HTTPS host allowlist and the
 * streaming SHA-256 check.
 */

interface NativeProgress {
  phase: "download" | "verify";
  receivedBytes: number;
  totalBytes: number;
  percent: number;
}

interface NativeChatResult {
  content: string;
  runtime: "ollama" | "sidecar";
}

const PROGRESS_EVENT = "model://progress";

export function createTauriRuntime(): Runtime {
  return {
    platform: "desktop",
    capabilities: { download: true, verify: true, cancel: false, localInference: true },

    async getStatus(): Promise<RuntimeStatus> {
      try {
        return await invoke<RuntimeStatus>("get_runtime_status");
      } catch (error) {
        throw nativeError(error, "MODEL_LOAD_FAILED");
      }
    },

    async fetchManifest(): Promise<ReleaseManifest> {
      let raw: string;
      try {
        raw = await invoke<string>("fetch_release_manifest");
      } catch (error) {
        throw nativeError(error, "MANIFEST_UNAVAILABLE");
      }
      let decoded: unknown;
      try {
        decoded = JSON.parse(raw);
      } catch {
        throw new RuntimeError("MANIFEST_INVALID");
      }
      return parseManifest(decoded);
    },

    async downloadModel(
      manifest: ReleaseManifest,
      onProgress: (progress: DownloadProgress) => void,
    ): Promise<DownloadResult> {
      let unlisten: UnlistenFn | null = null;
      try {
        unlisten = await listen<NativeProgress>(PROGRESS_EVENT, (event) => {
          const payload = event.payload;
          if (!payload || (payload.phase !== "download" && payload.phase !== "verify")) return;
          if (!Number.isFinite(payload.percent)) return;
          onProgress({
            phase: payload.phase,
            receivedBytes: Math.max(0, Number(payload.receivedBytes) || 0),
            totalBytes: Math.max(0, Number(payload.totalBytes) || 0),
            percent: Math.min(100, Math.max(0, payload.percent)),
          });
        });
        const result = await invoke<DownloadResult>("download_model", {
          sourceUrl: manifest.model.sourceUrl,
          sha256: manifest.model.sha256,
          sizeBytes: manifest.model.sizeBytes,
        });
        if (!SHA256_HEX.test(result.sha256) || result.sha256 !== manifest.model.sha256) {
          throw new RuntimeError("CHECKSUM_MISMATCH");
        }
        onProgress({
          phase: "verify",
          receivedBytes: result.sizeBytes,
          totalBytes: result.sizeBytes,
          percent: 100,
        });
        return {
          sha256: result.sha256,
          sizeBytes: result.sizeBytes,
          filePath: result.filePath,
        };
      } catch (error) {
        if (error instanceof RuntimeError) throw error;
        throw nativeError(error, "DOWNLOAD_FAILED");
      } finally {
        unlisten?.();
      }
    },

    async verifyModel(manifest: ReleaseManifest): Promise<VerifyResult> {
      try {
        const result = await invoke<VerifyResult>("verify_model", {
          expectedSha256: manifest.model.sha256,
        });
        return {
          status: result.status,
          expected: result.expected,
          actual: result.actual,
          sizeBytes: result.sizeBytes,
          message: result.message,
        };
      } catch (error) {
        throw nativeError(error, "MODEL_LOAD_FAILED");
      }
    },

    async deleteModel(): Promise<void> {
      try {
        await invoke<{ deleted: boolean }>("delete_model");
      } catch (error) {
        throw nativeError(error, "DOWNLOAD_FAILED");
      }
    },

    async chat(request: ChatRequestPayload, context: ChatContext): Promise<ChatResult> {
      if (context.mode === "remote") {
        const result = await remoteChat(context.endpoint, context.token, request);
        return { content: result.content, runtime: "remote", model: result.model };
      }
      try {
        const result = await invoke<NativeChatResult>("generate_chat", {
          messages: request.messages,
          systemPrompt: request.systemPrompt,
          temperature: request.temperature,
          topP: request.topP,
          maxTokens: request.maxTokens,
        });
        const content = typeof result.content === "string" ? result.content.trim() : "";
        if (!content) throw new RuntimeError("INFERENCE_FAILED");
        return {
          content: content.slice(0, 64_000),
          runtime: result.runtime === "ollama" ? "ollama" : "llama.cpp",
          model: MODEL.id,
        };
      } catch (error) {
        if (error instanceof RuntimeError) throw error;
        throw nativeError(error, "INFERENCE_FAILED");
      }
    },

    async cancel(): Promise<void> {
      // Desktop commands are short-lived and time out server-side at 120 s.
    },
  };
}
