import { z } from "zod";

/**
 * Single source of truth for PXM 1.0 identity, limits and release artifacts.
 * Consumed by the web hub, the relay backend, the desktop/Android client and
 * the release tooling so names, sizes and endpoints cannot drift.
 */

export const MODEL = {
  id: "saidpxm/pxm-1.0",
  name: "PXM 1.0",
  version: "1.0.0",
  parameters: "1.94B",
  quantization: "Q4_K_M",
  size: "~1.3 GB",
  memory: "8 GB RAM",
  context: "262,144 tokens",
  languages: "Arabic, French, English + 200+ languages and dialects",
  parentModel: "Qwen3.5-2B",
  ollamaCommand: "ollama run saidpxm/pxm-1.0",
  hfModel: "saidpxm/pxm-1.0",
  ggufFile: "PXM-1.0.Q4_K_M.gguf",
} as const;

export const MODEL_SYSTEM_PROMPT =
  "You are PXM AI version 1.0, an independent AI assistant developed by Mohamed Said Nadji at PXM Company in Algeria. You understand and communicate in over 200 languages and dialects, with specialized fluency in Arabic, French, and English. Respond naturally, politely, and professionally.";

/** SHA-256 and byte size of the published PXM 1.0 Q4_K_M GGUF layer. */
export const MODEL_GGUF_SHA256 =
  "341066f246d881afbc423fbb167d05a3fbee614b15b275a8860313562e345752";
export const MODEL_GGUF_SIZE_BYTES = 1_322_976_192;

/** Official content-addressed GGUF layer on the Ollama registry. */
export const MODEL_BLOB_URL = `https://registry.ollama.ai/v2/${MODEL.id}/blobs/sha256:${MODEL_GGUF_SHA256}`;

export const GGUF = {
  url: MODEL_BLOB_URL,
  modelfileUrl: `https://huggingface.co/${MODEL.hfModel}/resolve/main/Modelfile`,
  modelfile: `FROM ./${MODEL.ggufFile}

TEMPLATE {{ .Prompt }}
SYSTEM ${MODEL_SYSTEM_PROMPT}
RENDERER qwen3.5
PARSER qwen3.5
PARAMETER top_k 20
PARAMETER top_p 0.95
PARAMETER presence_penalty 1.5
PARAMETER temperature 0.8`,
  /** Expected size ceiling enforced while downloading (2 GiB). */
  maxBytes: 2 * 1024 * 1024 * 1024,
} as const;

export const SAMPLING_DEFAULTS = {
  temperature: 0.7,
  topP: 0.8,
  maxTokens: 512,
  topK: 20,
} as const;

export const LIMITS = {
  promptChars: 4000,
  systemPromptChars: 4000,
  historyMessages: 20,
  minTokens: 16,
  maxTokens: 1024,
  minTemperature: 0,
  maxTemperature: 1.5,
  minTopP: 0.1,
  maxTopP: 1,
  inferenceTimeoutMs: 120_000,
  manifestMaxBytes: 256 * 1024,
  manifestTimeoutMs: 10_000,
} as const;

export const DEFAULT_RELEASES_BASE_URL =
  "https://github.com/saidpxm/pxm-ai/releases/latest/download";

/** Files this project can publish. No Windows ARM, macOS Intel or x86 Android build exists. */
export const DOWNLOADS = [
  {
    id: "windows",
    os: "Windows",
    name: "PXM AI for Windows",
    file: "PXM-AI-1.0.0-x64-setup.exe",
    format: "NSIS installer",
    arch: "x64",
    note: "Windows 10 22H2 or newer. Per-user install.",
  },
  {
    id: "linux-appimage",
    os: "Linux",
    name: "PXM AI AppImage",
    file: "PXM-AI-1.0.0-x86_64.AppImage",
    format: "AppImage",
    arch: "x86_64",
    note: "Portable. Mark executable and run. glibc 2.31+.",
  },
  {
    id: "macos",
    os: "macOS",
    name: "PXM AI for macOS",
    file: "PXM-AI-1.0.0-aarch64.dmg",
    format: "Disk image",
    arch: "arm64",
    note: "macOS 11 or newer. Apple silicon.",
  },
  {
    id: "android",
    os: "Android",
    name: "PXM AI for Android",
    file: "PXM-AI-1.0.0-arm64.apk",
    format: "Android package",
    arch: "arm64-v8a",
    note: "Android 10+. Sideloaded APK; no Play Store listing.",
  },
] as const;

export type DownloadId = (typeof DOWNLOADS)[number]["id"];

export function downloadHref(baseUrl: string, id: DownloadId): string {
  const target = DOWNLOADS.find((item) => item.id === id);
  if (!target) throw new Error("unknown-download");
  return `${baseUrl.replace(/\/+$/, "")}/${target.file}`;
}

/** Release file names, kept identical to the CI release job output. */
export const RELEASE_FILES = {
  checksums: "SHA256SUMS.txt",
  manifest: "release-manifest.json",
} as const;

export const SHA256_HEX = /^[a-f0-9]{64}$/;

/** Only these HTTPS origins may serve model weights or release metadata. */
export const ALLOWED_DOWNLOAD_ORIGINS = [
  "https://github.com",
  "https://objects.githubusercontent.com",
  "https://release-assets.githubusercontent.com",
  "https://registry.ollama.ai",
  "https://huggingface.co",
  "https://cdn-lfs.huggingface.co",
  "https://cdn-lfs-us-1.hf.co",
  "https://cas-bridge.xethub.hf.co",
] as const;

const OFFICIAL_MODEL_SOURCES = [
  `https://registry.ollama.ai/v2/${MODEL.id}/blobs/sha256:`,
  `https://huggingface.co/${MODEL.hfModel}/resolve/`,
] as const;

/** True for the official Ollama blob prefix or the official Hugging Face repository. */
export function isOfficialModelSource(value: string): boolean {
  return OFFICIAL_MODEL_SOURCES.some((prefix) => value.startsWith(prefix));
}

const SafeFileName = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

const Sha256 = z.string().regex(SHA256_HEX, "expected lowercase hex SHA-256");

export const ReleaseArtifactSchema = z
  .object({
    id: z.enum(["windows", "linux-appimage", "macos", "android"]),
    file: SafeFileName,
    sha256: Sha256,
    sizeBytes: z.number().int().positive().max(2 * 1024 * 1024 * 1024),
  })
  .strict();

export const ModelReleaseSchema = z
  .object({
    id: z.literal(MODEL.id),
    file: z.literal(MODEL.ggufFile),
    sha256: Sha256,
    sizeBytes: z.number().int().positive().max(GGUF.maxBytes),
    sourceUrl: z
      .string()
      .url()
      .max(512)
      .refine(
        isOfficialModelSource,
        "model source must be the official Ollama blob or Hugging Face repository",
      ),
  })
  .strict();

export const ReleaseManifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    version: z.literal(MODEL.version),
    tag: z.string().min(1).max(64).regex(/^[A-Za-z0-9._-]+$/),
    publishedAt: z.string().datetime(),
    model: ModelReleaseSchema,
    artifacts: z.array(ReleaseArtifactSchema).min(1).max(DOWNLOADS.length),
  })
  .strict();

export type ReleaseArtifact = z.infer<typeof ReleaseArtifactSchema>;
export type ModelRelease = z.infer<typeof ModelReleaseSchema>;
export type ReleaseManifest = z.infer<typeof ReleaseManifestSchema>;

/** Returns the manifest entry file name for an artifact id. */
export function expectedArtifactFile(id: DownloadId): string {
  const target = DOWNLOADS.find((item) => item.id === id);
  if (!target) throw new Error("unknown-download");
  return target.file;
}
