import type { ReleaseManifest } from "@pxm/model-meta";
import { Capacitor } from "@capacitor/core";
import type { ChatTurn } from "./history";
import { createAndroidRuntime } from "./runtimes/android";
import { createTauriRuntime } from "./runtimes/tauri";
import { createWebRuntime } from "./runtimes/web";

export type Platform = "desktop" | "android" | "web";
export type InferenceMode = "local" | "remote";

export interface DownloadProgress {
  phase: "download" | "verify";
  receivedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface DownloadResult {
  sha256: string;
  sizeBytes: number;
  filePath: string;
}

export type VerifyStatus = "verified" | "mismatch" | "missing" | "unsupported";

export interface VerifyResult {
  status: VerifyStatus;
  expected: string | null;
  actual: string | null;
  sizeBytes: number | null;
  message: string;
}

export interface RuntimeStatus {
  platform: Platform;
  platformLabel: string;
  /** True when the platform shell owns model download, storage and verification. */
  managedByNative: boolean;
  modelPresent: boolean;
  modelSizeBytes: number | null;
  modelPath: string | null;
  inferenceEngine: "ollama" | "llama.cpp" | "none";
  inferenceLabel: string;
}

export interface ChatContext {
  mode: InferenceMode;
  endpoint: string;
  token: string;
}

export interface ChatRequestPayload {
  messages: ChatTurn[];
  systemPrompt: string;
  temperature: number;
  topP: number;
  maxTokens: number;
}

export interface ChatResult {
  content: string;
  runtime: "ollama" | "llama.cpp" | "remote";
  model: string;
}

export interface RuntimeCapabilities {
  download: boolean;
  verify: boolean;
  cancel: boolean;
  localInference: boolean;
}

export interface Runtime {
  readonly platform: Platform;
  readonly capabilities: RuntimeCapabilities;
  getStatus(): Promise<RuntimeStatus>;
  fetchManifest(): Promise<ReleaseManifest>;
  downloadModel(manifest: ReleaseManifest, onProgress: (progress: DownloadProgress) => void): Promise<DownloadResult>;
  verifyModel(manifest: ReleaseManifest): Promise<VerifyResult>;
  deleteModel(): Promise<void>;
  chat(request: ChatRequestPayload, context: ChatContext): Promise<ChatResult>;
  cancel(): Promise<void>;
}

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Picks the native shell when hosted by Tauri or Capacitor, otherwise the browser preview runtime. */
export function createRuntime(): Runtime {
  if (isTauri()) return createTauriRuntime();
  if (Capacitor.isNativePlatform()) return createAndroidRuntime();
  return createWebRuntime();
}

export const UNSUPPORTED_VERIFY: VerifyResult = {
  status: "unsupported",
  expected: null,
  actual: null,
  sizeBytes: null,
  message: "Model files are managed inside the packaged desktop and Android apps.",
};
