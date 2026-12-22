import {
  ALLOWED_DOWNLOAD_ORIGINS,
  DEFAULT_RELEASES_BASE_URL,
  LIMITS,
  RELEASE_FILES,
  ReleaseManifestSchema,
  type ReleaseManifest,
} from "@pxm/model-meta";
import { RuntimeError } from "./errors";

const ALLOWED_RELEASE_HOSTS = new Set(
  ALLOWED_DOWNLOAD_ORIGINS.map((origin) => new URL(origin).hostname.toLowerCase()),
);

/** Public manifest location. Overridable at build time for forks and self-hosting. */
export function manifestUrl(): string {
  const base = (import.meta.env.VITE_RELEASES_BASE_URL ?? DEFAULT_RELEASES_BASE_URL).replace(/\/+$/, "");
  return `${base}/${RELEASE_FILES.manifest}`;
}

function parseHttpsUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (url.port && url.port !== "443") return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Accepts only HTTPS, credential-free default-port response URLs. Redirect
 * targets must stay on the shared release-host allowlist or the configured
 * release host; a redirect to an unrelated host is never read.
 */
export function isAllowedManifestResponseUrl(requestedUrl: string, finalUrl: string): boolean {
  const requested = parseHttpsUrl(requestedUrl);
  const final = parseHttpsUrl(finalUrl);
  if (!requested || !final) return false;
  const host = final.hostname.toLowerCase();
  return ALLOWED_RELEASE_HOSTS.has(host) || host === requested.hostname.toLowerCase();
}

export function parseManifest(raw: unknown): ReleaseManifest {
  const parsed = ReleaseManifestSchema.safeParse(raw);
  if (!parsed.success) throw new RuntimeError("MANIFEST_INVALID");
  return parsed.data;
}

async function readManifestText(response: Response): Promise<string> {
  if (!response.body) throw new RuntimeError("MANIFEST_INVALID");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > LIMITS.manifestMaxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new RuntimeError("MANIFEST_INVALID");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * Fetches and validates the release manifest in the web preview / Android
 * WebView. Desktop uses the Rust command instead, which applies the same schema
 * check on the TypeScript side after the native fetch. Both reject plain HTTP,
 * credentials, non-443 ports and redirects to hosts outside the allowlist.
 */
export async function fetchManifestHttp(url: string = manifestUrl()): Promise<ReleaseManifest> {
  if (!parseHttpsUrl(url)) throw new RuntimeError("MANIFEST_UNAVAILABLE");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.manifestTimeoutMs);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "follow",
      signal: controller.signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new RuntimeError("MANIFEST_UNAVAILABLE");
    }
    if (!isAllowedManifestResponseUrl(url, response.url)) {
      await response.body?.cancel().catch(() => undefined);
      throw new RuntimeError("MANIFEST_UNAVAILABLE");
    }
    const text = await readManifestText(response);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new RuntimeError("MANIFEST_INVALID");
    }
    return parseManifest(raw);
  } catch (error) {
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError("MANIFEST_UNAVAILABLE");
  } finally {
    clearTimeout(timer);
  }
}
