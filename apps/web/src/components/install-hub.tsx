"use client";

import { useEffect, useRef, useState } from "react";
import { CopyButton } from "./copy-button";
import { DOWNLOADS, MODEL, RELEASE } from "@/lib/model";

type TabId = "cli" | "android";
type OsId = "linux" | "macos" | "windows";

const TABS: { id: TabId; label: string; hint: string }[] = [
  { id: "cli", label: "Ollama", hint: "CLI · fastest path" },
  { id: "android", label: "Android", hint: "APK download" },
];

const OS_META: Record<OsId, { label: string; install: string; note: string }> = {
  linux: {
    label: "Linux",
    install: "curl -fsSL https://ollama.com/install.sh | sh",
    note: "Installs the Ollama service and CLI on most x86_64 and arm64 distributions.",
  },
  macos: {
    label: "macOS",
    install: "brew install ollama",
    note: "Alternatively download the macOS app from ollama.com. Apple silicon recommended.",
  },
  windows: {
    label: "Windows",
    install: "winget install Ollama.Ollama",
    note: "Or download the official Windows installer from ollama.com.",
  },
};

function detectOs(): OsId {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
      ?.platform ?? navigator.platform ?? "";
  const ua = navigator.userAgent;
  if (/win/i.test(platform) || /Windows/i.test(ua)) return "windows";
  if (/mac/i.test(platform) || /Mac/i.test(ua)) return "macos";
  return "linux";
}

function formatSize(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function InstallHub() {
  const [tab, setTab] = useState<TabId>("cli");
  const [os, setOs] = useState<OsId>("linux");
  const [detected, setDetected] = useState(false);
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    cli: null,
    android: null,
  });

  useEffect(() => {
    setOs(detectOs());
    setDetected(true);
  }, []);

  function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    else return;
    event.preventDefault();
    const target = TABS[next];
    if (!target) return;
    setTab(target.id);
    tabRefs.current[target.id]?.focus();
  }

  return (
    <div className="install-hub">
      <div className="tabs" role="tablist" aria-label="Installation methods">
        {TABS.map((item, index) => (
          <button
            key={item.id}
            ref={(node) => {
              tabRefs.current[item.id] = node;
            }}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            className="tab"
            onClick={() => setTab(item.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            <span className="tab-label">{item.label}</span>
            <span className="tab-hint mono">{item.hint}</span>
          </button>
        ))}
      </div>

      <div
        className="tab-panel"
        role="tabpanel"
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
        tabIndex={0}
      >
        {tab === "cli" ? (
          <div className="install-cli">
            <div className="os-switch" role="group" aria-label="Operating system">
              {(Object.keys(OS_META) as OsId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  className="os-button"
                  data-active={os === id}
                  aria-pressed={os === id}
                  onClick={() => setOs(id)}
                >
                  {OS_META[id].label}
                  {detected && id === detectOs() ? <span className="os-auto">auto</span> : null}
                </button>
              ))}
            </div>

            <ol className="install-steps">
              <li>
                <div className="step-head">
                  <span className="step-num mono">01</span>
                  <div>
                    <h3>Install Ollama for {OS_META[os].label}</h3>
                    <p>{OS_META[os].note}</p>
                  </div>
                </div>
                <div className="code-block">
                  <code>
                    <span className="prompt-char" aria-hidden="true">
                      ${" "}
                    </span>
                    {OS_META[os].install}
                  </code>
                  <CopyButton value={OS_META[os].install} />
                </div>
              </li>

              <li>
                <div className="step-head">
                  <span className="step-num mono">02</span>
                  <div>
                    <h3>Run PXM 1.0</h3>
                    <p>
                      The first run pulls the {MODEL.size} Q4_K_M build and starts a local
                      session. Nothing leaves your machine.
                    </p>
                  </div>
                </div>
                <div className="code-block code-block-primary">
                  <code>
                    <span className="prompt-char" aria-hidden="true">
                      ${" "}
                    </span>
                    {MODEL.ollamaCommand}
                  </code>
                  <CopyButton value={MODEL.ollamaCommand} label="Copy command" />
                </div>
              </li>

              <li>
                <div className="step-head">
                  <span className="step-num mono">03</span>
                  <div>
                    <h3>Keep it warm (optional)</h3>
                    <p>
                      Start the model ahead of time so the first prompt is instant, or
                      inspect the local tag.
                    </p>
                  </div>
                </div>
                <div className="code-block">
                  <code>
                    <span className="prompt-char" aria-hidden="true">
                      ${" "}
                    </span>
                    ollama show {MODEL.id}
                  </code>
                  <CopyButton value={`ollama show ${MODEL.id}`} />
                </div>
              </li>
            </ol>

            <p className="install-footnote">
              Ollama listens only on <code className="inline-code">127.0.0.1:11434</code>{" "}
              by default. Prompts stay on your machine; this site does not run or proxy
              inference.
            </p>
          </div>
        ) : null}

        {tab === "android" ? (
          <div className="install-apps">
            <div className="release-strip">
              <div>
                <span className="status-dot status-dot-live" aria-hidden="true" />
                <strong>PXM AI {RELEASE.version}</strong>
                <span className="release-channel mono">stable</span>
              </div>
              <div className="release-links mono">
                <a href={RELEASE.checksums}>SHA256SUMS.txt</a>
              </div>
            </div>

            <div className="download-grid">
              {DOWNLOADS.map((item) => (
                <article key={item.id} className="download-card">
                  <div className="download-top">
                    <span className="download-os mono">{item.os}</span>
                    <span className="download-format mono">{item.arch}</span>
                  </div>
                  <h3>{item.name}</h3>
                  <p className="download-note">{item.note}</p>
                  <div className="download-file mono">{item.file}</div>
                  <div className="download-meta">
                    <span>
                      {item.format} · {formatSize(item.hosted.sizeBytes)}
                    </span>
                    <span className="download-checksum">
                      SHA-256: <a href={RELEASE.checksums}>SHA256SUMS.txt</a>
                    </span>
                  </div>
                  <p className="download-hash mono">
                    <span>SHA-256</span>
                    <span>{item.hosted.sha256}</span>
                  </p>
                  <a
                    className="btn btn-secondary download-button"
                    href={item.href}
                    download
                  >
                    Download <span aria-hidden="true">↓</span>
                  </a>
                </article>
              ))}
            </div>

            <p className="install-footnote">
              The Android APK is built from this source tree, signed for sideloading, and
              served above with its SHA-256 in{" "}
              <a href={RELEASE.checksums}>SHA256SUMS.txt</a>. It runs the quantized model
              on-device with llama.cpp. Verify the checksum before installing.
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
