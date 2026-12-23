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
 * Release metadata for downloads offered by the install hub.
 *
 * The Android APK is hosted on GitHub Releases (v1.0.0) and redirected from
 * /downloads/PXM-AI-1.0.0-arm64.apk via public/_redirects, because Cloudflare
 * Pages enforces a 25 MiB per-asset limit.
 */
export const HOSTED_DOWNLOADS = {
  android: {
    sha256: "200f1c58850b93ee07aceaf4976d00eef2e402409f43c41cfbeeabd8e0081896",
    sizeBytes: 61573296,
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
