import { useEffect, useRef, useState } from "react";
import { LIMITS, MODEL } from "@pxm/model-meta";
import { resolveSlashSkills, type Skill } from "../lib/skills";
import type { InferenceMode } from "../lib/storage";
import type { Conversation } from "../lib/storage";
import type { RuntimeStatus } from "../lib/runtime";
import { IconAgent, IconFork, IconModel, IconSend, IconSliders, IconSparkles, IconStop } from "./Icons";
import { Logo } from "./Logo";
import { Markdown } from "./Markdown";

export interface ChatNotice {
  tone: "info" | "error" | "success";
  text: string;
}

interface ChatViewProps {
  conversation: Conversation | null;
  pending: boolean;
  pendingHere: boolean;
  pendingKind: "chat" | "subagent" | null;
  canCancel: boolean;
  status: RuntimeStatus | null;
  mode: InferenceMode;
  systemPrompt: string;
  skills: Skill[];
  notice: ChatNotice | null;
  controlsOpen: boolean;
  onOpenControls: () => void;
  onOpenSubagent: () => void;
  onOpenSkills: () => void;
  onOpenModel: () => void;
  onOpenSettings: () => void;
  onSend: (prompt: string) => boolean;
  onStop: () => void;
  onForkMessage: (messageId: string) => void;
}

const SUGGESTIONS: Array<{ label: string; prompt: string }> = [
  {
    label: "Explain a concept",
    prompt: "Explain how a local large language model runs on a laptop, in plain language.",
  },
  {
    label: "Draft a reply",
    prompt: "Draft a short, polite reply to a colleague asking for a project status update.",
  },
  {
    label: "Review code",
    prompt: "Review this Python function for bugs and clarity:\n\n```python\ndef average(values):\n    return sum(values) / len(values)\n```",
  },
  {
    label: "Plan something",
    prompt: "Outline a two-week plan to learn the basics of a new language, 30 minutes a day.",
  },
];

function formatTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

/** Returns the lowercase slash query while the user is still typing the command name. */
function getSlashQuery(raw: string): string | null {
  if (!raw.startsWith("/") || raw.includes("\n")) return null;
  return /^\/([a-z0-9-]*)$/.test(raw) ? raw.slice(1).toLowerCase() : null;
}

export function ChatView({
  conversation,
  pending,
  pendingHere,
  pendingKind,
  canCancel,
  status,
  mode,
  systemPrompt,
  skills,
  notice,
  controlsOpen,
  onOpenControls,
  onOpenSubagent,
  onOpenSkills,
  onOpenModel,
  onOpenSettings,
  onSend,
  onStop,
  onForkMessage,
}: ChatViewProps) {
  const [input, setInput] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashClosed, setSlashClosed] = useState(false);
  const streamRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messages = conversation?.messages ?? [];
  const isEmpty = messages.length === 0;
  const enabledSkills = skills.filter((skill) => skill.enabled);
  const slashQuery = slashClosed ? null : getSlashQuery(input);
  const slashMatches =
    slashQuery === null
      ? []
      : enabledSkills
          .filter((skill) => {
            const haystack = `${skill.id} ${skill.name} ${skill.description}`.toLowerCase();
            return haystack.includes(slashQuery);
          })
          .slice(0, 6);

  useEffect(() => {
    const node = streamRef.current;
    if (!node) return;
    node.scrollTop = isEmpty ? 0 : node.scrollHeight;
  }, [messages.length, pendingHere, conversation?.id, isEmpty]);

  useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 200)}px`;
  }, [input]);

  useEffect(() => {
    setSlashIndex(0);
  }, [slashQuery]);

  useEffect(() => {
    setInput("");
    setSlashClosed(false);
    setSlashIndex(0);
  }, [conversation?.id]);

  function submit(raw: string) {
    if (pending) return;
    const text = raw.trim().slice(0, LIMITS.promptChars);
    if (!text) return;
    if (onSend(text)) {
      setInput("");
      setSlashClosed(false);
    }
  }

  function chooseSkill(skill: Skill) {
    setInput((previous) => {
      const trimmed = previous.trim();
      const command = `/${skill.id}`;
      let next: string;
      if (!trimmed || /^\/[a-z0-9-]*$/.test(trimmed)) {
        next = `${command} `;
      } else if (trimmed.split(/\s+/, 1)[0] === command) {
        next = previous;
      } else {
        next = `${command} ${trimmed}`;
      }
      return next.slice(0, LIMITS.promptChars);
    });
    setSlashClosed(false);
    setSlashIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (slashMatches.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSlashIndex((current) => (current + 1) % slashMatches.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSlashIndex((current) => (current - 1 + slashMatches.length) % slashMatches.length);
        return;
      }
      if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        chooseSkill(slashMatches[slashIndex] ?? slashMatches[0]!);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setSlashClosed(true);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit(input);
    }
  }

  const localMissing = mode === "local" && status !== null && status.inferenceEngine === "none";
  const placeholder =
    mode === "remote"
      ? "Message PXM 1.0 through your remote endpoint…"
      : localMissing
        ? "Download PXM 1.0 in the Model tab, or start Ollama, to chat locally…"
        : "Write a message, or type / for skills. Enter to send, Shift+Enter for a new line…";
  const appliedSkills = resolveSlashSkills(input, skills).skills;
  const footerHint =
    slashQuery !== null
      ? slashMatches.length > 0
        ? "↑↓ choose a skill · Enter to insert · Esc to close"
        : "No matching skill — open Manage to create one."
      : appliedSkills.length > 0 && input.trim().length > 0
        ? `${appliedSkills.map((skill) => `/${skill.id}`).join(" ")} active — finish your message and press Enter.`
        : "Enter to send · type / for skills · Chats stay on this device";

  return (
    <section className="chat-view" aria-label="Chat workspace">
      <header className="view-head chat-head">
        <div className="view-title">
          <span className="kicker mono">Workspace</span>
          <h1>{conversation ? conversation.title : "New chat"}</h1>
        </div>
        <div className="view-actions">
          <span className="mode-chip mono" data-mode={mode}>
            {mode === "remote" ? "Remote endpoint" : "Local only"}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenSubagent}
            title="Delegate a task to a focused subagent"
          >
            <IconAgent size={14} />
            Subagent
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-pressed={controlsOpen}
            aria-controls="chat-controls"
            onClick={onOpenControls}
          >
            <IconSliders size={14} />
            Prompt &amp; params
          </button>
        </div>
      </header>

      <div className="chat-body">
        <div
          className="chat-stream"
          ref={streamRef}
          role="log"
          aria-live="polite"
          aria-label="Conversation messages"
          tabIndex={0}
        >
          {isEmpty ? (
            <div className="chat-empty">
              <div className="empty-mark">
                <Logo size={40} />
              </div>
              <p className="kicker mono">Private · Local-first · Open weights</p>
              <h2>
                What should <span className="accent-text">PXM 1.0</span> work on?
              </h2>
              <p className="empty-copy">
                {mode === "remote"
                  ? "Remote mode is on. Messages are sent to the endpoint you configured in Settings until you switch back to Local only."
                  : "Runs on this device with Ollama or the bundled llama.cpp runtime. Nothing leaves your machine unless you opt into remote mode in Settings."}
              </p>
              <div className="prompt-summary">
                <div className="prompt-summary-head">
                  <span className="kicker mono">System prompt</span>
                  <button type="button" className="link-btn" onClick={onOpenControls}>
                    Edit system prompt
                  </button>
                </div>
                <p>{systemPrompt}</p>
              </div>
              <div className="suggestion-grid">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion.label}
                    type="button"
                    className="suggestion"
                    disabled={pending}
                    onClick={() => submit(suggestion.prompt)}
                  >
                    <span className="suggestion-label">{suggestion.label}</span>
                    <span className="suggestion-prompt">{suggestion.prompt.split("\n")[0]}</span>
                  </button>
                ))}
              </div>
              {localMissing ? (
                <div className="empty-hint">
                  <IconModel size={16} />
                  <span>
                    No local model detected yet. Download PXM 1.0, verify its SHA-256 and load it from the
                    Model tab.
                  </span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenModel}>
                    Open Model
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="message-list">
              {messages.map((message) => {
                const isSubagent = message.kind === "subagent";
                return (
                  <article key={message.id} className="message" data-role={message.role} data-kind={message.kind ?? "chat"}>
                    <div className="message-head mono">
                      <span className="message-author">
                        {message.role === "user" ? "You" : isSubagent ? "PXM subagent" : MODEL.name}
                        {isSubagent ? <span className="msg-badge">SUBAGENT</span> : null}
                      </span>
                      <span className="message-head-right">
                        <span className="message-time">{formatTime(message.createdAt)}</span>
                        <button
                          type="button"
                          className="msg-fork"
                          title="Fork a new conversation from this message"
                          aria-label="Fork conversation from this message"
                          onClick={() => onForkMessage(message.id)}
                        >
                          <IconFork size={12} />
                          Fork
                        </button>
                      </span>
                    </div>
                    {isSubagent && message.task ? (
                      <div className="message-task mono">
                        <span>Delegated task</span>
                        <p>{message.task}</p>
                      </div>
                    ) : null}
                    <div className="message-body">
                      {message.role === "assistant" ? (
                        <Markdown content={message.content} />
                      ) : (
                        <p className="user-text">{message.content}</p>
                      )}
                    </div>
                  </article>
                );
              })}
              {pendingHere ? (
                <article
                  className="message"
                  data-role="assistant"
                  data-kind={pendingKind === "subagent" ? "subagent" : "chat"}
                  aria-label={pendingKind === "subagent" ? "PXM subagent is working" : "PXM 1.0 is responding"}
                >
                  <div className="message-head mono">
                    <span className="message-author">
                      {pendingKind === "subagent" ? "PXM subagent" : MODEL.name}
                      {pendingKind === "subagent" ? <span className="msg-badge">SUBAGENT</span> : null}
                    </span>
                    <span className="message-time">generating</span>
                  </div>
                  <div className="message-body">
                    <p className="pending-line">
                      <span className="pending-square" aria-hidden="true" />
                      {pendingKind === "subagent"
                        ? "Working on the delegated task in an isolated call."
                        : "Working locally. CPU replies can take 10–60 seconds."}
                    </p>
                  </div>
                </article>
              ) : null}
            </div>
          )}
        </div>

        <div className="composer-wrap">
          {notice ? (
            <div
              className="notice"
              data-tone={notice.tone}
              role={notice.tone === "error" ? "alert" : "status"}
            >
              <span className="notice-mark mono" aria-hidden="true">
                {notice.tone === "error" ? "!" : notice.tone === "success" ? "✓" : "i"}
              </span>
              <span>{notice.text}</span>
            </div>
          ) : null}

          <div className="skill-bar">
            <span className="kicker mono">Skills /</span>
            <div className="skill-chips">
              {enabledSkills.length === 0 ? (
                <span className="skill-chip-empty">No skills enabled</span>
              ) : (
                enabledSkills.map((skill) => (
                  <button
                    key={skill.id}
                    type="button"
                    className="skill-chip mono"
                    title={skill.description}
                    disabled={pending}
                    onClick={() => chooseSkill(skill)}
                  >
                    <IconSparkles size={11} />/{skill.id}
                  </button>
                ))
              )}
            </div>
            <button type="button" className="link-btn skill-manage" onClick={onOpenSkills}>
              Manage
            </button>
          </div>

          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              submit(input);
            }}
          >
            <div className="composer-box">
              {slashQuery !== null ? (
                slashMatches.length > 0 ? (
                  <div className="slash-menu" role="listbox" aria-label="Skills">
                    {slashMatches.map((skill, index) => (
                      <button
                        key={skill.id}
                        type="button"
                        role="option"
                        aria-selected={index === slashIndex}
                        className="slash-item"
                        data-active={index === slashIndex}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => chooseSkill(skill)}
                      >
                        <span className="slash-item-id mono">/{skill.id}</span>
                        <span className="slash-item-text">
                          <strong>{skill.name}</strong>
                          <span>{skill.description}</span>
                        </span>
                      </button>
                    ))}
                    <div className="slash-hint mono">↑↓ choose · Enter select · Esc close</div>
                  </div>
                ) : (
                  <div className="slash-menu slash-menu-empty" role="status">
                    <span>No skill matches &ldquo;/{slashQuery}&rdquo;.</span>
                    <button type="button" className="link-btn" onClick={onOpenSkills}>
                      Manage skills
                    </button>
                  </div>
                )
              ) : null}
              <label className="sr-only" htmlFor="chat-input">
                Message PXM 1.0
              </label>
              <textarea
                id="chat-input"
                ref={inputRef}
                className="composer-input"
                rows={1}
                maxLength={LIMITS.promptChars}
                placeholder={placeholder}
                value={input}
                onChange={(event) => {
                  setInput(event.target.value.slice(0, LIMITS.promptChars));
                  setSlashClosed(false);
                }}
                onKeyDown={onKeyDown}
              />
              <div className="composer-actions">
                {pendingHere && canCancel ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onStop}>
                    <IconStop size={12} />
                    Stop
                  </button>
                ) : null}
                <button
                  type="submit"
                  className="btn btn-primary composer-send"
                  disabled={pending || input.trim().length === 0}
                >
                  <IconSend size={14} />
                  {pendingHere ? "Generating" : "Send"}
                </button>
              </div>
            </div>
            <div className="composer-foot mono">
              <span>
                {pending && !pendingHere
                  ? "Another chat is generating. Wait or stop it before sending."
                  : footerHint}
              </span>
              <span>
                {input.length.toLocaleString()}/{LIMITS.promptChars.toLocaleString()}
              </span>
            </div>
          </form>
          <p className="composer-privacy">
            {mode === "remote" ? (
              <>
                Remote mode sends prompts to your configured endpoint.{" "}
                <button type="button" className="link-btn" onClick={onOpenSettings}>
                  Change in Settings
                </button>
              </>
            ) : (
              <>Nothing is sent to a remote server. Prompts are processed on this device.</>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}
