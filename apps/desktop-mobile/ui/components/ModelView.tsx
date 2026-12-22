import { MODEL, type ReleaseManifest } from "@pxm/model-meta";
import { formatBytes, clampPercent } from "../lib/history";
import type { DownloadProgress, RuntimeStatus, VerifyResult } from "../lib/runtime";
import { IconDownload, IconModel, IconRefresh, IconShield, IconTrash } from "./Icons";

export type ManifestState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; manifest: ReleaseManifest }
  | { status: "error"; message: string };

interface ModelViewProps {
  status: RuntimeStatus | null;
  manifest: ManifestState;
  downloading: boolean;
  progress: DownloadProgress | null;
  verifying: boolean;
  verify: VerifyResult | null;
  onRefreshStatus: () => void;
  onFetchManifest: () => void;
  onDownload: () => void;
  onVerify: () => void;
  onDelete: () => void;
}

export function ModelView({
  status,
  manifest,
  downloading,
  progress,
  verifying,
  verify,
  onRefreshStatus,
  onFetchManifest,
  onDownload,
  onVerify,
  onDelete,
}: ModelViewProps) {
  const native = status?.managedByNative ?? false;
  const present = status?.modelPresent ?? false;
  const ready = manifest.status === "ready" ? manifest.manifest : null;
  const busy = downloading || verifying;

  return (
    <section className="page-view" aria-label="Model manager">
      <header className="view-head">
        <div className="view-title">
          <span className="kicker mono">On-device runtime</span>
          <h1>Model manager</h1>
        </div>
        <div className="view-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRefreshStatus}>
            <IconRefresh size={14} />
            Refresh status
          </button>
        </div>
      </header>

      <div className="page-scroll">
        <div className="stack">
          <div className="card model-hero">
            <div className="model-hero-mark" aria-hidden="true">
              <IconModel size={22} />
            </div>
            <div className="model-hero-text">
              <span className="kicker mono">{MODEL.id}</span>
              <h2>
                {MODEL.name}
                <span className="tag mono">Q4_K_M · {MODEL.parameters}</span>
              </h2>
              <p>
                {MODEL.quantization} GGUF weights ({MODEL.size}) tuned for {MODEL.memory} of RAM.
                Download is verified against the release manifest SHA-256 before anything is loaded.
              </p>
            </div>
            <div className="model-state" data-ready={present}>
              <span className={present ? "status-dot status-dot-live" : "status-dot"} aria-hidden="true" />
              <span className="mono">{present ? "MODEL READY" : "NOT DOWNLOADED"}</span>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <h3>Runtime</h3>
                <span className="kicker mono">{status?.platformLabel ?? "Detecting…"}</span>
              </div>
              <dl className="kv">
                <div>
                  <dt>Engine</dt>
                  <dd>{status?.inferenceLabel ?? "Checking…"}</dd>
                </div>
                <div>
                  <dt>Model file</dt>
                  <dd className="mono break">{MODEL.ggufFile}</dd>
                </div>
                <div>
                  <dt>Stored size</dt>
                  <dd className="mono">{formatBytes(status?.modelSizeBytes ?? null)}</dd>
                </div>
                <div>
                  <dt>Storage</dt>
                  <dd>{native ? "App-private directory" : "Ollama or browser preview"}</dd>
                </div>
              </dl>
              <p className="card-note">
                {native
                  ? "Weights are stored inside the app's private data directory. No other app can read them and they are deleted with the app."
                  : "The browser preview does not manage model files. Use the packaged desktop app or the Android app to download and verify PXM 1.0."}
              </p>
            </div>

            <div className="card">
              <div className="card-head">
                <h3>Release manifest</h3>
                <span className="kicker mono">{manifest.status.toUpperCase()}</span>
              </div>
              {manifest.status === "ready" ? (
                <>
                  <dl className="kv">
                    <div>
                      <dt>Release</dt>
                      <dd className="mono">{manifest.manifest.tag}</dd>
                    </div>
                    <div>
                      <dt>Published</dt>
                      <dd className="mono">
                        {new Date(manifest.manifest.publishedAt).toLocaleDateString()}
                      </dd>
                    </div>
                    <div>
                      <dt>Model size</dt>
                      <dd className="mono">{formatBytes(manifest.manifest.model.sizeBytes)}</dd>
                    </div>
                    <div>
                      <dt>Expected SHA-256</dt>
                      <dd className="mono break-sm">{manifest.manifest.model.sha256}</dd>
                    </div>
                  </dl>
                  <details className="manifest-list">
                    <summary>Release artifacts ({manifest.manifest.artifacts.length})</summary>
                    <ul>
                      {manifest.manifest.artifacts.map((artifact) => (
                        <li key={artifact.id}>
                          <span className="mono">{artifact.id}</span>
                          <span className="mono break-sm">{artifact.sha256}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </>
              ) : manifest.status === "loading" ? (
                <p className="card-note">Fetching the manifest over HTTPS…</p>
              ) : manifest.status === "error" ? (
                <div className="notice" data-tone="error" role="alert">
                  <span className="notice-mark mono" aria-hidden="true">!</span>
                  <span>{manifest.message}</span>
                </div>
              ) : (
                <p className="card-note">
                  Fetch the release manifest to see the expected checksum and size before
                  downloading.
                </p>
              )}
              <div className="card-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={manifest.status === "loading" || busy}
                  onClick={onFetchManifest}
                >
                  <IconRefresh size={14} />
                  {manifest.status === "ready" ? "Refresh manifest" : "Fetch manifest"}
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Download &amp; verify</h3>
              <span className="kicker mono">SHA-256 integrity gate</span>
            </div>

            {downloading && progress ? (
              <div className="progress-block" aria-live="polite">
                <div className="progress-meta mono">
                  <span>
                    {progress.phase === "verify"
                      ? "Verifying SHA-256…"
                      : "Downloading model weights…"}
                  </span>
                  <span>
                    {formatBytes(progress.receivedBytes)} / {formatBytes(progress.totalBytes)} ·{" "}
                    {clampPercent(progress.percent).toFixed(1)}%
                  </span>
                </div>
                <div
                  className="progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(clampPercent(progress.percent))}
                  aria-label="Model download progress"
                >
                  <span
                    className="progress-fill"
                    data-phase={progress.phase}
                    style={{ width: `${clampPercent(progress.percent)}%` }}
                  />
                </div>
                <p className="card-note">
                  Verify runs while streaming and again on the temporary file. A mismatch deletes the
                  file and nothing is loaded.
                </p>
              </div>
            ) : null}

            {verify ? (
              <div className="notice" data-tone={verify.status === "verified" ? "success" : verify.status === "mismatch" ? "error" : "info"} role="status">
                <span className="notice-mark mono" aria-hidden="true">
                  {verify.status === "verified" ? "✓" : verify.status === "mismatch" ? "!" : "i"}
                </span>
                <span>
                  {verify.message}
                  {verify.actual ? (
                    <span className="notice-detail mono break-sm">
                      stored: {verify.actual}
                    </span>
                  ) : null}
                </span>
              </div>
            ) : null}

            <div className="verify-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!native || !ready || busy}
                onClick={onDownload}
                title={
                  !native
                    ? "Only available in the packaged desktop and Android apps"
                    : !ready
                      ? "Fetch the release manifest first"
                      : undefined
                }
              >
                <IconDownload size={15} />
                {downloading ? "Downloading…" : present ? "Re-download model" : "Download PXM 1.0"}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!native || !ready || busy}
                onClick={onVerify}
              >
                <IconShield size={15} />
                {verifying ? "Verifying…" : "Verify stored file"}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={!native || !present || busy}
                onClick={onDelete}
              >
                <IconTrash size={15} />
                Delete model
              </button>
            </div>
            {!native ? (
              <p className="card-note">
                Browser preview: start Ollama locally and run{" "}
                <code className="mono">ollama run {MODEL.id}</code> to chat. Model download, storage
                and checksum verification are handled by the packaged apps.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
