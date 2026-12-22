export type RuntimeErrorCode =
  | "MANIFEST_UNAVAILABLE"
  | "MANIFEST_INVALID"
  | "CHECKSUM_MISMATCH"
  | "SIZE_MISMATCH"
  | "DOWNLOAD_FAILED"
  | "DOWNLOAD_CANCELLED"
  | "NOT_DOWNLOADED"
  | "MODEL_LOAD_FAILED"
  | "INFERENCE_FAILED"
  | "ABORTED"
  | "UNSUPPORTED"
  | "REMOTE_DISABLED"
  | "REMOTE_CONFIG"
  | "REMOTE_AUTH"
  | "REMOTE_RATE_LIMIT"
  | "REMOTE_ERROR";

const MESSAGES: Record<RuntimeErrorCode, string> = {
  MANIFEST_UNAVAILABLE:
    "The release manifest could not be reached. Check your connection and try again.",
  MANIFEST_INVALID:
    "The release manifest failed validation, so nothing was downloaded.",
  CHECKSUM_MISMATCH:
    "The downloaded file did not match the SHA-256 checksum in the release manifest. The temporary file was deleted and nothing was loaded.",
  SIZE_MISMATCH:
    "The download size did not match the release manifest. The temporary file was deleted.",
  DOWNLOAD_FAILED: "The download did not finish. Nothing was loaded.",
  DOWNLOAD_CANCELLED: "Download cancelled. The partial file was deleted.",
  NOT_DOWNLOADED: "Download the PXM 1.0 model in the Model tab before chatting locally.",
  MODEL_LOAD_FAILED:
    "The model could not be loaded. Start Ollama with the PXM 1.0 model, or download the model in the Model tab.",
  INFERENCE_FAILED:
    "The local model did not answer. Check free memory and try again. Nothing was sent to a remote server.",
  ABORTED: "Generation stopped.",
  UNSUPPORTED: "This action is only available in the packaged desktop and Android apps.",
  REMOTE_DISABLED: "Remote inference is not enabled on this endpoint.",
  REMOTE_CONFIG: "The remote endpoint could not be used. Check the URL and try again.",
  REMOTE_AUTH: "The remote endpoint rejected the access token.",
  REMOTE_RATE_LIMIT: "The remote endpoint is rate-limiting requests. Try again shortly.",
  REMOTE_ERROR: "The remote endpoint could not complete the request. No details were shared.",
};

export class RuntimeError extends Error {
  readonly code: RuntimeErrorCode;

  constructor(code: RuntimeErrorCode, message?: string) {
    super(message ?? MESSAGES[code]);
    this.name = "RuntimeError";
    this.code = code;
  }

  static fromCode(code: string): RuntimeError {
    return new RuntimeError(code in MESSAGES ? (code as RuntimeErrorCode) : "DOWNLOAD_FAILED");
  }
}

/** Maps arbitrary thrown values to a short, non-technical sentence. Internal details are never shown. */
export function runtimeErrorMessage(error: unknown): string {
  if (error instanceof RuntimeError) return error.message;
  return "Something went wrong. Nothing was sent to a remote server. Check the Model tab and try again.";
}

export function errorCode(error: unknown): RuntimeErrorCode | null {
  return error instanceof RuntimeError ? error.code : null;
}

/** Native commands reject with short codes; map them to fixed user-facing errors. */
export function nativeError(error: unknown, fallback: RuntimeErrorCode): RuntimeError {
  const raw = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  const token = raw.split(":")[0]?.trim() ?? "";
  if (token in MESSAGES) return RuntimeError.fromCode(token);
  return new RuntimeError(fallback);
}
