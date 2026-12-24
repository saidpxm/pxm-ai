import { useEffect, useState } from "react";
import { LIMITS, MODEL_SYSTEM_PROMPT, SAMPLING_DEFAULTS } from "@pxm/model-meta";
import type { Settings } from "../lib/storage";
import { IconClose, IconRefresh } from "./Icons";

interface ControlsDrawerProps {
  open: boolean;
  settings: Settings;
  onUpdate: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

export function ControlsDrawer({ open, settings, onUpdate, onClose }: ControlsDrawerProps) {
  const [draft, setDraft] = useState(settings.systemPrompt);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(settings.systemPrompt);
      setSaved(false);
    }
    // Only resync when the drawer opens; saving the draft must keep its confirmation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const trimmed = draft.trim();
  const dirty = trimmed !== settings.systemPrompt;
  const valid = trimmed.length > 0 && draft.length <= LIMITS.systemPromptChars;

  function savePrompt() {
    if (!valid) return;
    onUpdate({ systemPrompt: trimmed });
    setSaved(true);
  }

  return (
    <div className="drawer-layer" role="presentation">
      <div className="drawer-scrim" aria-hidden="true" onClick={onClose} />
      <aside
        id="chat-controls"
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="System prompt and chat parameters"
      >
        <header className="drawer-head">
          <div>
            <span className="kicker mono">System prompt &amp; parameters</span>
            <h2>Prompt and generation controls</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Close prompt and parameters" onClick={onClose}>
            <IconClose size={16} />
          </button>
        </header>
        <div className="drawer-body">
          <div className="drawer-note prompt-editor">
            <div className="drawer-note-head">
              <label className="kicker mono" htmlFor="drawer-system-prompt">
                System prompt
              </label>
              <span className="mono drawer-note-meta">
                {draft.length.toLocaleString()}/{LIMITS.systemPromptChars.toLocaleString()}
              </span>
            </div>
            <textarea
              id="drawer-system-prompt"
              className="text-input mono prompt-area"
              rows={7}
              maxLength={LIMITS.systemPromptChars}
              value={draft}
              spellCheck={false}
              onChange={(event) => {
                setDraft(event.target.value.slice(0, LIMITS.systemPromptChars));
                setSaved(false);
              }}
            />
            <p className="drawer-hint">
              Shown to the model before every chat. Skills selected with <code className="mono">/name</code> are
              added on top for that message only.
            </p>
            <div className="card-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!dirty || !valid}
                onClick={savePrompt}
              >
                Save prompt
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={draft === MODEL_SYSTEM_PROMPT}
                onClick={() => {
                  setDraft(MODEL_SYSTEM_PROMPT);
                  onUpdate({ systemPrompt: MODEL_SYSTEM_PROMPT });
                  setSaved(false);
                }}
              >
                <IconRefresh size={13} />
                Restore default
              </button>
            </div>
            {saved && !dirty ? <span className="field-ok mono">Prompt saved on this device.</span> : null}
            {!valid ? (
              <span className="field-error" role="alert">
                The system prompt cannot be empty.
              </span>
            ) : null}
          </div>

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
            <span className="slider-hint">Lower is focused and repeatable; higher is more varied.</span>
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
            <span className="slider-hint">Nucleus sampling cutoff over the token distribution.</span>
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
            <span className="slider-hint">Upper bound on the reply length. Long CPU replies take longer.</span>
          </label>
        </div>
        <footer className="drawer-foot">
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
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            Done
          </button>
        </footer>
      </aside>
    </div>
  );
}
