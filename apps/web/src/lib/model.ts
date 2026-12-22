import {
  DOWNLOADS as SHARED_DOWNLOADS,
  MODEL,
  MODEL_SYSTEM_PROMPT,
} from "@pxm/model-meta";

export { MODEL, MODEL_SYSTEM_PROMPT };

export type HostedDownload = {
  sha256: string;
  sizeBytes: number;
};

/**
 * Artifacts present under apps/web/public/downloads.
 *
 * Android is the locally built, self-signed release APK and the only app
 * download offered by the install hub, alongside the Ollama path.
 */
export const HOSTED_DOWNLOADS = {
  android: {
    sha256: "ca61a5d40e0c50ccc13f274ff61bb8c784f52c1607a40bcea49a0f9ea1f5cbf2",
    sizeBytes: 60258404,
  },
} as const;

export const RELEASE = {
  version: MODEL.version,
  channel: "stable",
  published: "2026-12-22",
  checksums: "/downloads/SHA256SUMS.txt",
} as const;

const ANDROID = SHARED_DOWNLOADS.find((item) => item.id === "android");
if (!ANDROID) throw new Error("Android download metadata missing");

export type DownloadTarget = {
  id: typeof ANDROID.id;
  os: string;
  name: string;
  file: string;
  format: string;
  arch: string;
  note: string;
  href: string;
  hosted: HostedDownload;
};

export const DOWNLOADS: DownloadTarget[] = [
  {
    ...ANDROID,
    href: `/downloads/${ANDROID.file}`,
    hosted: HOSTED_DOWNLOADS.android,
  },
];
