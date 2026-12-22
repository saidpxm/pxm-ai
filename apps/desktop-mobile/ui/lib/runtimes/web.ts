import { MODEL, SAMPLING_DEFAULTS } from "@pxm/model-meta";
import { z } from "zod";
import { RuntimeError } from "../errors";
import { fetchManifestHttp } from "../manifest";
import { remoteChat } from "../remote";
import {
  UNSUPPORTED_VERIFY,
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
 * Browser preview runtime. It cannot download or verify model files (the
 * packaged apps own that); it can talk to a local Ollama on loopback so the UI
 * stays demonstrable in `pnpm dev`. It is never used inside Tauri or Capacitor.
 */

const OLLAMA_BASE = "http://localhost:11434";

const OllamaTagsSchema = z.object({
  models: z.array(z.object({ name: z.string().optional(), model: z.string().optional() })).optional(),
});

const OllamaChatSchema = z.object({
  message: z.object({ content: z.string() }),
});

let activeController: AbortController | null = null;

async function hasOllamaModel(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2_500);
  try {
    const response = await fetch(`${OLLAMA_BASE}/api/tags`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const parsed = OllamaTagsSchema.safeParse(await response.json());
    if (!parsed.success) return false;
    return (parsed.data.models ?? []).some((entry) => {
      const name = entry.name ?? entry.model ?? "";
      return name === MODEL.id || name.startsWith(`${MODEL.id}:`);
    });
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createWebRuntime(): Runtime {
  return {
    platform: "web",
    capabilities: { download: false, verify: false, cancel: true, localInference: true },

    async getStatus(): Promise<RuntimeStatus> {
      const available = await hasOllamaModel();
      return {
        platform: "web",
        platformLabel: "Browser preview",
        managedByNative: false,
        modelPresent: available,
        modelSizeBytes: null,
        modelPath: null,
        inferenceEngine: available ? "ollama" : "none",
        inferenceLabel: available
          ? `Ollama · ${MODEL.id}`
          : "Ollama not detected on localhost:11434",
      };
    },

    fetchManifest() {
      return fetchManifestHttp();
    },

    async downloadModel(_manifest, _onProgress: (progress: DownloadProgress) => void): Promise<DownloadResult> {
      throw new RuntimeError("UNSUPPORTED");
    },

    async verifyModel(): Promise<VerifyResult> {
      return UNSUPPORTED_VERIFY;
    },

    async deleteModel(): Promise<void> {
      throw new RuntimeError("UNSUPPORTED");
    },

    async chat(request: ChatRequestPayload, context: ChatContext): Promise<ChatResult> {
      if (context.mode === "remote") {
        const result = await remoteChat(context.endpoint, context.token, request);
        return { content: result.content, runtime: "remote", model: result.model };
      }

      if (!(await hasOllamaModel())) throw new RuntimeError("MODEL_LOAD_FAILED");

      const controller = new AbortController();
      activeController = controller;
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 120_000);
      try {
        const response = await fetch(`${OLLAMA_BASE}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({
            model: MODEL.id,
            messages: [{ role: "system", content: request.systemPrompt }, ...request.messages],
            stream: false,
            think: false,
            options: {
              temperature: request.temperature,
              top_p: request.topP,
              num_predict: request.maxTokens,
              top_k: SAMPLING_DEFAULTS.topK,
            },
          }),
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          throw new RuntimeError("INFERENCE_FAILED");
        }
        const parsed = OllamaChatSchema.safeParse(await response.json());
        const content = parsed.success ? parsed.data.message.content.trim() : "";
        if (!content) throw new RuntimeError("INFERENCE_FAILED");
        return { content: content.slice(0, 64_000), runtime: "ollama", model: MODEL.id };
      } catch (error) {
        if (error instanceof RuntimeError) throw error;
        if (controller.signal.aborted) {
          throw new RuntimeError(timedOut ? "INFERENCE_FAILED" : "ABORTED");
        }
        throw new RuntimeError("INFERENCE_FAILED");
      } finally {
        clearTimeout(timer);
        if (activeController === controller) activeController = null;
      }
    },

    async cancel(): Promise<void> {
      activeController?.abort();
    },
  };
}
