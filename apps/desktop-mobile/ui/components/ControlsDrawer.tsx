import { LIMITS, SAMPLING_DEFAULTS } from "@pxm/model-meta";
import type { Settings } from "../lib/storage";
import { IconClose, IconRefresh } from "./Icons";

interface ControlsDrawerProps {
  open: boolean;
  settings: Settings;
  onUpdate: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

export function ControlsDrawer({ open, settings, onUpdate, onClose }: ControlsDrawerProps) {
  if (!open) return null;

  return (
    <div className="drawer-layer" role="presentation">
      <div className="drawer-scrim" aria-hidden="true" onClick={onClose} />
      <aside
        id="chat-controls"
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Chat parameters"
      >
        <header className="drawer-head">
          <div>
            <span className="kicker mono">Chat parameters</span>
            <h2>Generation controls</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Close parameters" onClick={onClose}>
            <IconClose size={16} />
          </button>
        </header>
        <div className="drawer-body">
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
          <div className="drawer-note">
            <span className="kicker mono">System prompt</span>
            <p>{settings.systemPrompt}</p>
            <span className="mono drawer-note-meta">
              {settings.systemPrompt.length.toLocaleString()}/{LIMITS.systemPromptChars.toLocaleString()} chars
              · edit in Settings
            </span>
          </div>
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
