import { useState } from "react";
import {
  DEFAULT_SKILLS,
  MAX_SKILLS,
  SKILL_LIMITS,
  makeSkillId,
  validateSkill,
  type Skill,
} from "../lib/skills";
import { IconPlus, IconRefresh, IconSparkles, IconTrash } from "./Icons";

interface SkillsViewProps {
  skills: Skill[];
  onSave: (skill: Skill) => void;
  onDelete: (id: string) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onReset: () => void;
}

interface Draft {
  originalId: string | null;
  name: string;
  description: string;
  instructions: string;
  enabled: boolean;
}

const EMPTY_DRAFT: Draft = {
  originalId: null,
  name: "",
  description: "",
  instructions: "",
  enabled: true,
};

export function SkillsView({ skills, onSave, onDelete, onToggle, onReset }: SkillsViewProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);

  function startCreate() {
    if (skills.length >= MAX_SKILLS) {
      setError(`You can keep up to ${MAX_SKILLS} skills. Delete one before adding another.`);
      return;
    }
    setError(null);
    setDraft({ ...EMPTY_DRAFT });
  }

  function startEdit(skill: Skill) {
    setError(null);
    setDraft({
      originalId: skill.id,
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      enabled: skill.enabled,
    });
  }

  function saveDraft() {
    if (!draft) return;
    const name = draft.name.trim();
    const description = draft.description.trim();
    const instructions = draft.instructions.trim();
    if (!name || !description || !instructions) {
      setError("Name, description and instructions are all required.");
      return;
    }
    let id: string;
    if (draft.originalId) {
      id = draft.originalId;
    } else {
      try {
        id = makeSkillId(name, skills);
      } catch {
        setError("Could not create a unique skill id. Try a shorter name.");
        return;
      }
    }
    const candidate: Skill = { id, name, description, instructions, enabled: draft.enabled };
    const invalid = validateSkill(candidate);
    if (invalid) {
      setError(invalid);
      return;
    }
    onSave(candidate);
    setDraft(null);
    setError(null);
  }

  const enabledCount = skills.filter((skill) => skill.enabled).length;

  return (
    <section className="page-view" aria-label="Skills">
      <header className="view-head">
        <div className="view-title">
          <span className="kicker mono">Harness</span>
          <h1>Skills</h1>
        </div>
        <div className="view-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={startCreate}>
            <IconPlus size={14} />
            New skill
          </button>
        </div>
      </header>

      <div className="page-scroll">
        <div className="stack">
          <div className="card">
            <div className="card-head">
              <h3>Reusable instructions</h3>
              <span className="kicker mono">
                {enabledCount}/{skills.length} available
              </span>
            </div>
            <p className="card-note">
              In chat, type <code className="mono">/</code> or tap a skill chip to invoke a skill. Only
              the skills you invoke are appended to that request&apos;s system prompt, and they stay on
              this device. You can combine several commands, for example{" "}
              <code className="mono">/reviewer /tutor review this function</code>.
            </p>
            <div className="card-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onReset();
                  setDraft(null);
                  setError(null);
                }}
              >
                <IconRefresh size={13} />
                Restore built-in skills
              </button>
            </div>
          </div>

          {error ? (
            <div className="notice" data-tone="error" role="alert">
              <span className="notice-mark mono" aria-hidden="true">!</span>
              <span>{error}</span>
            </div>
          ) : null}

          {draft ? (
            <div className="card skill-editor">
              <div className="card-head">
                <h3>{draft.originalId ? "Edit skill" : "Create skill"}</h3>
                <span className="kicker mono">
                  {draft.originalId ? `/${draft.originalId}` : "New"}
                </span>
              </div>
              <div className="skill-form">
                <label className="field">
                  <span className="field-label mono">Name</span>
                  <input
                    className="text-input"
                    type="text"
                    maxLength={SKILL_LIMITS.nameChars}
                    placeholder="Bug triager"
                    value={draft.name}
                    onChange={(event) =>
                      setDraft({ ...draft, name: event.target.value.slice(0, SKILL_LIMITS.nameChars) })
                    }
                  />
                </label>
                <label className="field">
                  <span className="field-label mono">Short description</span>
                  <input
                    className="text-input"
                    type="text"
                    maxLength={SKILL_LIMITS.descriptionChars}
                    placeholder="Turns a bug report into clear reproduction steps."
                    value={draft.description}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        description: event.target.value.slice(0, SKILL_LIMITS.descriptionChars),
                      })
                    }
                  />
                </label>
                <label className="field">
                  <span className="field-label mono">Instructions</span>
                  <textarea
                    className="text-input mono prompt-area"
                    rows={5}
                    maxLength={SKILL_LIMITS.instructionsChars}
                    placeholder="What should the model do when this skill is invoked?"
                    value={draft.instructions}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        instructions: event.target.value.slice(0, SKILL_LIMITS.instructionsChars),
                      })
                    }
                  />
                  <span className="field-meta mono">
                    {draft.instructions.length.toLocaleString()}/{SKILL_LIMITS.instructionsChars.toLocaleString()}
                  </span>
                </label>
                <label className="skill-check">
                  <input
                    type="checkbox"
                    checked={draft.enabled}
                    onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
                  />
                  <span>Available in chat slash commands</span>
                </label>
              </div>
              <div className="card-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={saveDraft}>
                  {draft.originalId ? "Save skill" : "Create skill"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setDraft(null);
                    setError(null);
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          {skills.length === 0 ? (
            <div className="card">
              <p className="card-note">No skills yet. Create one or restore the built-in skills.</p>
            </div>
          ) : (
            <div className="skill-list">
              {skills.map((skill) => {
                const active = skill.enabled;
                return (
                  <article key={skill.id} className="card skill-card" data-enabled={active}>
                    <div className="skill-card-head">
                      <div className="skill-title">
                        <span className="skill-mark" aria-hidden="true">
                          <IconSparkles size={16} />
                        </span>
                        <div>
                          <h3>{skill.name}</h3>
                          <span className="mono skill-id">/{skill.id}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-pressed={active}
                        onClick={() => onToggle(skill.id, !active)}
                      >
                        {active ? "Enabled" : "Disabled"}
                      </button>
                    </div>
                    <p className="skill-desc">{skill.description}</p>
                    <details className="skill-instructions">
                      <summary>Instructions ({skill.instructions.length} chars)</summary>
                      <p>{skill.instructions}</p>
                    </details>
                    <div className="card-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => startEdit(skill)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          onDelete(skill.id);
                          if (draft?.originalId === skill.id) setDraft(null);
                        }}
                      >
                        <IconTrash size={13} />
                        Delete
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <p className="card-note">
            Built-in skills: {DEFAULT_SKILLS.map((skill) => `/${skill.id}`).join(", ")}. Skills are stored
            locally in this app.
          </p>
        </div>
      </div>
    </section>
  );
}
