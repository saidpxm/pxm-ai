import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { MODEL, SAMPLING_DEFAULTS, SHA256_HEX, type ReleaseManifest } from "@pxm/model-meta";
import { RuntimeError, nativeError } from "../errors";
import { clampPercent } from "../history";
import { fetchManifestHttp } from "../manifest";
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
 * Capacitor Android runtime.
 * - PxmNative (this app's plugin, app/src/main/java/ai/pxm/mobile/PxmNativePlugin.java)
 *   downloads into app-private storage, hashes while streaming and verifies
 *   SHA-256 against the release manifest before a file is kept.
 * - llama-cpp-capacitor embeds llama.cpp through JNI for on-device inference.
 */

interface NativeModelStatus {
  present: boolean;
  verified: boolean;
  sizeBytes: number;
  filePath: string;
}

interface NativeDownloadResult {
  sha256: string;
  sizeBytes: number;
  filePath: string;
}

interface NativeVerifyResult {
  status: "verified" | "mismatch" | "missing";
  actual: string | null;
  sizeBytes: number;
}

interface NativeProgress {
  receivedBytes: number;
  totalBytes: number;
  percent: number;
}

interface PxmNativePlugin {
  getModelStatus(): Promise<NativeModelStatus>;
  downloadModel(options: { url: string; sha256: string; sizeBytes: number }): Promise<NativeDownloadResult>;
  verifyModel(options: { sha256: string }): Promise<NativeVerifyResult>;
  deleteModel(): Promise<{ deleted: boolean }>;
  cancelDownload(): Promise<void>;
  addListener(
    eventName: "downloadProgress",
    listener: (data: NativeProgress) => void,
  ): Promise<PluginListenerHandle>;
}

const PxmNative = registerPlugin<PxmNativePlugin>("PxmNative");

type LlamaModule = typeof import("llama-cpp-capacitor");
type LlamaContext = import("llama-cpp-capacitor").LlamaContext;

let llamaModule: Promise<LlamaModule> | null = null;
let context: LlamaContext | null = null;
let contextLoading: Promise<LlamaContext> | null = null;
let cancelled = false;

function loadLlama(): Promise<LlamaModule> {
  llamaModule ??= import("llama-cpp-capacitor");
  return llamaModule;
}

async function ensureContext(): Promise<LlamaContext> {
  if (context) return context;
  if (!contextLoading) {
    contextLoading = (async () => {
      const status = await PxmNative.getModelStatus();
      if (!status.present || !status.filePath) throw new RuntimeError("NOT_DOWNLOADED");
      if (!status.verified) throw new RuntimeError("MODEL_LOAD_FAILED");
      const llama = await loadLlama();
      const threads = Math.max(2, Math.min(6, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
      const created = await llama.initLlama({
        model: status.filePath,
        n_ctx: 8192,
        n_threads: threads,
        use_progress_callback: true,
        n_gpu_layers: 0,
      });
      context = created;
      return created;
    })().finally(() => {
      contextLoading = null;
    });
  }
  return contextLoading;
}

async function releaseContext(): Promise<void> {
  if (contextLoading) await contextLoading.catch(() => undefined);
  const current = context;
  context = null;
  if (current) await current.release().catch(() => undefined);
}

function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "";
}

export function createAndroidRuntime(): Runtime {
  return {
    platform: "android",
    capabilities: { download: true, verify: true, cancel: true, localInference: true },

    async getStatus(): Promise<RuntimeStatus> {
      try {
        const status = await PxmNative.getModelStatus();
        const ready = status.present && status.verified;
        return {
          platform: "android",
          platformLabel: "Android · on-device",
          managedByNative: true,
          modelPresent: ready,
          modelSizeBytes: ready ? status.sizeBytes : null,
          modelPath: ready ? status.filePath : null,
          inferenceEngine: "llama.cpp",
          inferenceLabel: ready
            ? "llama.cpp · on-device model ready"
            : status.present
              ? "llama.cpp · stored model failed integrity verification"
              : "llama.cpp · model not downloaded",
        };
      } catch (error) {
        throw nativeError(errorText(error), "MODEL_LOAD_FAILED");
      }
    },

    fetchManifest() {
      return fetchManifestHttp();
    },

    async downloadModel(
      manifest: ReleaseManifest,
      onProgress: (progress: DownloadProgress) => void,
    ): Promise<DownloadResult> {
      let handle: PluginListenerHandle | null = null;
      try {
        handle = await PxmNative.addListener("downloadProgress", (payload) => {
          if (!payload || !Number.isFinite(payload.percent)) return;
          onProgress({
            phase: "download",
            receivedBytes: Math.max(0, Number(payload.receivedBytes) || 0),
            totalBytes: Math.max(0, Number(payload.totalBytes) || 0),
            percent: clampPercent(payload.percent),
          });
        });
        const result = await PxmNative.downloadModel({
          url: manifest.model.sourceUrl,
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
        return { sha256: result.sha256, sizeBytes: result.sizeBytes, filePath: result.filePath };
      } catch (error) {
        if (error instanceof RuntimeError) throw error;
        throw nativeError(errorText(error), "DOWNLOAD_FAILED");
      } finally {
        await handle?.remove().catch(() => undefined);
      }
    },

    async verifyModel(manifest: ReleaseManifest): Promise<VerifyResult> {
      try {
        const result = await PxmNative.verifyModel({ sha256: manifest.model.sha256 });
        if (result.status === "verified") {
          return {
            status: "verified",
            expected: manifest.model.sha256,
            actual: result.actual ?? manifest.model.sha256,
            sizeBytes: result.sizeBytes,
            message: "SHA-256 matches the release manifest.",
          };
        }
        if (result.status === "mismatch") {
          return {
            status: "mismatch",
            expected: manifest.model.sha256,
            actual: result.actual,
            sizeBytes: result.sizeBytes,
            message: "The stored model does not match the release manifest. Delete it and download again.",
          };
        }
        return {
          status: "missing",
          expected: manifest.model.sha256,
          actual: null,
          sizeBytes: null,
          message: "No model file is stored on this device yet.",
        };
      } catch (error) {
        throw nativeError(errorText(error), "MODEL_LOAD_FAILED");
      }
    },

    async deleteModel(): Promise<void> {
      await releaseContext();
      try {
        await PxmNative.deleteModel();
      } catch (error) {
        throw nativeError(errorText(error), "DOWNLOAD_FAILED");
      }
    },

    async chat(request: ChatRequestPayload, contextInfo: ChatContext): Promise<ChatResult> {
      if (contextInfo.mode === "remote") {
        const result = await remoteChat(contextInfo.endpoint, contextInfo.token, request);
        return { content: result.content, runtime: "remote", model: result.model };
      }

      cancelled = false;
      try {
        const ctx = await ensureContext();
        const result = await ctx.completion({
          messages: [
            { role: "system", content: request.systemPrompt },
            ...request.messages.map((message) => ({ role: message.role, content: message.content })),
          ],
          n_predict: request.maxTokens,
          temperature: request.temperature,
          top_p: request.topP,
          top_k: SAMPLING_DEFAULTS.topK,
          enable_thinking: false,
          stop: [],
        });
        const content = (result.content || result.text || "").trim();
        if (!content) throw new RuntimeError("INFERENCE_FAILED");
        return { content: content.slice(0, 64_000), runtime: "llama.cpp", model: MODEL.id };
      } catch (error) {
        if (error instanceof RuntimeError) throw error;
        if (cancelled) throw new RuntimeError("ABORTED");
        if (errorText(error).includes("NOT_DOWNLOADED")) throw new RuntimeError("NOT_DOWNLOADED");
        throw new RuntimeError("INFERENCE_FAILED");
      }
    },

    async cancel(): Promise<void> {
      cancelled = true;
      await context?.stopCompletion().catch(() => undefined);
    },
  };
}
