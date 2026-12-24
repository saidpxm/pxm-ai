import { useEffect, useState } from "react";
import { LIMITS } from "@pxm/model-meta";
import { DEFAULT_SUBAGENT_INSTRUCTIONS } from "../lib/subagent";
import { IconAgent, IconClose } from "./Icons";

interface SubagentDrawerProps {
  open: boolean;
  hasContext: boolean;
  pending: boolean;
  onRun: (task: string, instructions: string) => boolean;
  onClose: () => void;
}

export function SubagentDrawer({ open, hasContext, pending, onRun, onClose }: SubagentDrawerProps) {
  const [task, setTask] = useState("");
  const [instructions, setInstructions] = useState(DEFAULT_SUBAGENT_INSTRUCTIONS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTask("");
      setInstructions(DEFAULT_SUBAGENT_INSTRUCTIONS);
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const trimmedTask = task.trim();
  const valid = trimmedTask.length > 0 && trimmedTask.length <= LIMITS.promptChars;

  function submit() {
    if (!valid) {
      setError("Enter a task for the subagent first.");
      return;
    }
    const accepted = onRun(trimmedTask, instructions.trim() || DEFAULT_SUBAGENT_INSTRUCTIONS);
    if (accepted) onClose();
  }

  return (
    <div className="drawer-layer" role="presentation">
      <div className="drawer-scrim" aria-hidden="true" onClick={onClose} />
      <aside
        id="subagent-panel"
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Delegate to subagent"
      >
        <header className="drawer-head">
          <div>
            <span className="kicker mono">Harness · Subagent</span>
            <h2>Delegate a task</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Close subagent panel" onClick={onClose}>
            <IconClose size={16} />
          </button>
        </header>
        <div className="drawer-body">
          <p className="drawer-hint">
            The subagent runs a separate model call with its own instructions and returns a
            self-contained result into this chat. It uses the same local runtime (or remote relay if
            enabled); no tools or network access are granted to it.
          </p>
          <label className="field">
            <span className="field-label mono">Task</span>
            <textarea
              className="text-input"
              rows={4}
              maxLength={LIMITS.promptChars}
              placeholder="For example: Read the conversation and draft a concise bug report with reproduction steps."
              value={task}
              onChange={(event) => {
                setTask(event.target.value.slice(0, LIMITS.promptChars));
                setError(null);
              }}
            />
            <span className="field-meta mono">
              {task.length.toLocaleString()}/{LIMITS.promptChars.toLocaleString()}
            </span>
          </label>
          <label className="field">
            <span className="field-label mono">Subagent instructions</span>
            <textarea
              className="text-input mono prompt-area"
              rows={5}
              maxLength={1200}
              value={instructions}
              spellCheck={false}
              onChange={(event) => setInstructions(event.target.value.slice(0, 1200))}
            />
          </label>
          {error ? (
            <div className="notice" data-tone="error" role="alert">
              <span className="notice-mark mono" aria-hidden="true">!</span>
              <span>{error}</span>
            </div>
          ) : null}
          <p className="drawer-hint">
            {hasContext
              ? "Recent turns of this chat (up to 8 messages / 6000 characters) are passed as context."
              : "No chat messages yet, so the subagent starts from your task only."}
          </p>
        </div>
        <footer className="drawer-foot">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pending}
            onClick={() => {
              setInstructions(DEFAULT_SUBAGENT_INSTRUCTIONS);
            }}
          >
            Reset instructions
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={pending || !valid} onClick={submit}>
            <IconAgent size={14} />
            {pending ? "Subagent running…" : "Run subagent"}
          </button>
        </footer>
      </aside>
    </div>
  );
}
