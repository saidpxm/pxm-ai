import { useEffect, useState } from "react";
import { LIMITS, MODEL_SYSTEM_PROMPT, SAMPLING_DEFAULTS } from "@pxm/model-meta";
import { THEMES, THEME_META, type Theme } from "@pxm/design-tokens";
import { runtimeErrorMessage } from "../lib/errors";
import { probeRemote, validateRemoteEndpoint } from "../lib/remote";
import type { InferenceMode, Settings } from "../lib/storage";
import { IconLock, IconRefresh, IconShield } from "./Icons";

interface SettingsViewProps {
  theme: Theme;
  onChooseTheme: (theme: Theme) => void;
  settings: Settings;
  onUpdate: (patch: Partial<Settings>) => void;
  token: string;
  onTokenChange: (token: string) => void;
}

type ProbeState =
  | { status: "idle" }
  | { status: "probing" }
  | { status: "ok"; version: string }
  | { status: "error"; message: string };

export function SettingsView({
  theme,
  onChooseTheme,
  settings,
  onUpdate,
  token,
  onTokenChange,
}: SettingsViewProps) {
  const [promptDraft, setPromptDraft] = useState(settings.systemPrompt);
  const [endpointDraft, setEndpointDraft] = useState(settings.remoteEndpoint);
  const [probe, setProbe] = useState<ProbeState>({ status: "idle" });
  const [endpointError, setEndpointError] = useState<string | null>(null);

  useEffect(() => {
    setPromptDraft(settings.systemPrompt);
  }, [settings.systemPrompt]);

  useEffect(() => {
    setEndpointDraft(settings.remoteEndpoint);
  }, [settings.remoteEndpoint]);

  const promptDirty = promptDraft.trim() !== settings.systemPrompt;
  const promptValid = promptDraft.trim().length > 0 && promptDraft.length <= LIMITS.systemPromptChars;

  function applyPrompt() {
    if (!promptValid) return;
    onUpdate({ systemPrompt: promptDraft.trim() });
  }

  function chooseMode(mode: InferenceMode) {
    if (mode === "local") {
      onUpdate({ mode: "local" });
      return;
    }
    const normalized = validateRemoteEndpoint(endpointDraft);
    if (!normalized) {
      setEndpointError(
        "Enter an HTTPS origin only, for example https://ai.example.com — no path, query or credentials.",
      );
      return;
    }
    setEndpointError(null);
    onUpdate({ mode: "remote", remoteEndpoint: normalized });
  }

  function saveEndpoint() {
    const normalized = validateRemoteEndpoint(endpointDraft);
    if (!normalized) {
      setEndpointError(
        "Enter an HTTPS origin only, for example https://ai.example.com — no path, query or credentials.",
      );
      return;
    }
    setEndpointError(null);
    setEndpointDraft(normalized);
    onUpdate({ remoteEndpoint: normalized, mode: settings.mode === "remote" ? "remote" : settings.mode });
    if (settings.mode === "remote") setProbe({ status: "idle" });
  }

  async function testConnection() {
    const normalized = validateRemoteEndpoint(endpointDraft);
    if (!normalized) {
      setEndpointError(
        "Enter an HTTPS origin only, for example https://ai.example.com — no path, query or credentials.",
      );
      return;
    }
    setEndpointError(null);
    setProbe({ status: "probing" });
    try {
      const result = await probeRemote(normalized);
      setProbe({ status: "ok", version: result.version });
    } catch (error) {
      setProbe({ status: "error", message: runtimeErrorMessage(error) });
    }
  }

  return (
    <section className="page-view" aria-label="Settings">
      <header className="view-head">
        <div className="view-title">
          <span className="kicker mono">Preferences</span>
          <h1>Settings</h1>
        </div>
        <div className="view-actions">
          <span className="mode-chip mono" data-mode={settings.mode}>
            {settings.mode === "remote" ? "Remote endpoint" : "Local only"}
          </span>
        </div>
      </header>

      <div className="page-scroll">
        <div className="stack">
          <div className="card">
            <div className="card-head">
              <h3>Appearance</h3>
              <span className="kicker mono">Three flat themes</span>
            </div>
            <div className="theme-grid" role="radiogroup" aria-label="Colour theme">
              {THEMES.map((id) => {
                const meta = THEME_META[id];
                const active = theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className="theme-card"
                    data-active={active}
                    onClick={() => onChooseTheme(id)}
                  >
                    <span className="theme-card-swatch" style={{ background: meta.swatch }} aria-hidden="true">
                      <span className="theme-card-bar" style={{ background: id === "paper" ? "#6d28d9" : id === "terminal" ? "#22c55e" : "#8b5cf6" }} />
                    </span>
                    <span className="theme-card-body">
                      <span className="theme-card-name">{meta.name}</span>
                      <span className="theme-card-desc">{meta.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>System prompt</h3>
              <span className="kicker mono">
                {promptDraft.length.toLocaleString()}/{LIMITS.systemPromptChars.toLocaleString()}
              </span>
            </div>
            <label className="sr-only" htmlFor="system-prompt">
              System prompt
            </label>
            <textarea
              id="system-prompt"
              className="text-input mono prompt-area"
              rows={6}
              maxLength={LIMITS.systemPromptChars}
              value={promptDraft}
              onChange={(event) => setPromptDraft(event.target.value.slice(0, LIMITS.systemPromptChars))}
              spellCheck={false}
            />
            <div className="card-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!promptDirty || !promptValid}
                onClick={applyPrompt}
              >
                Save prompt
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={promptDraft === MODEL_SYSTEM_PROMPT && !promptDirty}
                onClick={() => {
                  setPromptDraft(MODEL_SYSTEM_PROMPT);
                  onUpdate({ systemPrompt: MODEL_SYSTEM_PROMPT });
                }}
              >
                <IconRefresh size={13} />
                Restore default
              </button>
            </div>
            <p className="card-note">
              Applied as the system message on this device for every local chat, and sent to your
              own relay when remote mode is on. The default identifies PXM AI 1.0 by name.
            </p>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Sampling parameters</h3>
              <span className="kicker mono">Deterministic ranges</span>
            </div>
            <div className="slider-grid">
              <label className="slider-row">
                <span className="slider-label">
                  <span>Temperature</span>
                  <span className="mono">{settings.temperature.toFixed(2)}</span>
                </span>
                <input
                  type="range"
                  min={LIMITS.minTemperature}
                  max={LIMITS.maxTemperature}
                  step={0.05}
                  value={settings.temperature}
                  onChange={(event) => onUpdate({ temperature: Number(event.target.value) })}
                />
              </label>
              <label className="slider-row">
                <span className="slider-label">
                  <span>Top-p</span>
                  <span className="mono">{settings.topP.toFixed(2)}</span>
                </span>
                <input
                  type="range"
                  min={LIMITS.minTopP}
                  max={LIMITS.maxTopP}
                  step={0.05}
                  value={settings.topP}
                  onChange={(event) => onUpdate({ topP: Number(event.target.value) })}
                />
              </label>
              <label className="slider-row">
                <span className="slider-label">
                  <span>Max new tokens</span>
                  <span className="mono">{settings.maxTokens}</span>
                </span>
                <input
                  type="range"
                  min={LIMITS.minTokens}
                  max={LIMITS.maxTokens}
                  step={16}
                  value={settings.maxTokens}
                  onChange={(event) => onUpdate({ maxTokens: Math.round(Number(event.target.value)) })}
                />
              </label>
            </div>
            <div className="card-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  onUpdate({
                    temperature: SAMPLING_DEFAULTS.temperature,
                    topP: SAMPLING_DEFAULTS.topP,
                    maxTokens: SAMPLING_DEFAULTS.maxTokens,
                  })
                }
              >
                <IconRefresh size={13} />
                Reset defaults
              </button>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Inference mode</h3>
              <span className="kicker mono">Local by default</span>
            </div>
            <div className="mode-options" role="radiogroup" aria-label="Inference mode">
              <button
                type="button"
                role="radio"
                aria-checked={settings.mode === "local"}
                className="mode-option"
                data-active={settings.mode === "local"}
                onClick={() => chooseMode("local")}
              >
                <span className="mode-option-title">Local only</span>
                <span className="mode-option-copy">
                  Prompts are processed on this device with Ollama or the bundled llama.cpp runtime.
                  No network request leaves your machine.
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={settings.mode === "remote"}
                className="mode-option"
                data-active={settings.mode === "remote"}
                onClick={() => chooseMode("remote")}
              >
                <span className="mode-option-title">Remote endpoint (opt-in)</span>
                <span className="mode-option-copy">
                  Send prompts over HTTPS to a PXM relay you configure. The endpoint must allow this
                  app's origin and remote chat must be enabled on that server.
                </span>
              </button>
            </div>

            <div className="remote-form">
              <label className="field">
                <span className="field-label mono">Endpoint origin</span>
                <input
                  type="url"
                  className="text-input mono"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://ai.example.com"
                  value={endpointDraft}
                  onChange={(event) => {
                    setEndpointDraft(event.target.value.slice(0, 300));
                    setEndpointError(null);
                  }}
                  onBlur={saveEndpoint}
                />
                {endpointError ? <span className="field-error" role="alert">{endpointError}</span> : null}
              </label>
              <label className="field">
                <span className="field-label mono">
                  <IconLock size={12} /> Access token (memory only)
                </span>
                <input
                  type="password"
                  className="text-input mono"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Not saved — cleared when the app closes"
                  value={token}
                  onChange={(event) => onTokenChange(event.target.value.slice(0, 512))}
                />
              </label>
              <div className="card-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={probe.status === "probing"}
                  onClick={() => void testConnection()}
                >
                  {probe.status === "probing" ? "Testing…" : "Test connection"}
                </button>
              </div>
              {probe.status === "ok" ? (
                <div className="notice" data-tone="success" role="status">
                  <span className="notice-mark mono" aria-hidden="true">✓</span>
                  <span>Relay reachable · backend version {probe.version}. No prompt or token was sent.</span>
                </div>
              ) : probe.status === "error" ? (
                <div className="notice" data-tone="error" role="alert">
                  <span className="notice-mark mono" aria-hidden="true">!</span>
                  <span>{probe.message}</span>
                </div>
              ) : null}
            </div>
            <p className="card-note">
              In remote mode, only HTTPS origins are accepted. The token lives in memory for this
              session and is never written to disk. Switching back to Local only stops all remote
              traffic immediately.
            </p>
          </div>

          <div className="card">
            <div className="card-head">
              <h3>Privacy &amp; security</h3>
              <span className="kicker mono">Built-in controls</span>
            </div>
            <ul className="control-list">
              <li>
                <IconShield size={15} />
                <span>
                  <strong>Model integrity.</strong> Downloads are pinned to the release manifest's
                  SHA-256 and size ceiling, streamed to app-private storage, and deleted on mismatch
                  before any load.
                </span>
              </li>
              <li>
                <IconShield size={15} />
                <span>
                  <strong>No remote code.</strong> The webview loads only bundled assets under a
                  strict Content-Security-Policy; model output is rendered as text, never as HTML.
                </span>
              </li>
              <li>
                <IconShield size={15} />
                <span>
                  <strong>Local history.</strong> Conversations and settings stay in this device's
                  app storage. Nothing is synced or sent to PXM.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
