import { useEffect, useRef, useState } from "react";
import { LIMITS, MODEL } from "@pxm/model-meta";
import type { InferenceMode } from "../lib/storage";
import type { Conversation } from "../lib/storage";
import type { RuntimeStatus } from "../lib/runtime";
import { IconModel, IconSend, IconSliders, IconStop } from "./Icons";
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
  canCancel: boolean;
  status: RuntimeStatus | null;
  mode: InferenceMode;
  notice: ChatNotice | null;
  controlsOpen: boolean;
  onOpenControls: () => void;
  onOpenModel: () => void;
  onOpenSettings: () => void;
  onSend: (prompt: string) => boolean;
  onStop: () => void;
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

export function ChatView({
  conversation,
  pending,
  pendingHere,
  canCancel,
  status,
  mode,
  notice,
  controlsOpen,
  onOpenControls,
  onOpenModel,
  onOpenSettings,
  onSend,
  onStop,
}: ChatViewProps) {
  const [input, setInput] = useState("");
  const streamRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messages = conversation?.messages ?? [];
  const isEmpty = messages.length === 0;

  useEffect(() => {
    const node = streamRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, pendingHere, conversation?.id]);

  useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 200)}px`;
  }, [input]);

  function submit(raw: string) {
    if (pending) return;
    const text = raw.trim().slice(0, LIMITS.promptChars);
    if (!text) return;
    if (onSend(text)) setInput("");
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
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
        : "Write a message. Enter to send, Shift+Enter for a new line…";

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
            aria-pressed={controlsOpen}
            aria-controls="chat-controls"
            onClick={onOpenControls}
          >
            <IconSliders size={14} />
            Parameters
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
              {messages.map((message) => (
                <article key={message.id} className="message" data-role={message.role}>
                  <div className="message-head mono">
                    <span className="message-author">
                      {message.role === "user" ? "You" : MODEL.name}
                    </span>
                    <span className="message-time">{formatTime(message.createdAt)}</span>
                  </div>
                  <div className="message-body">
                    {message.role === "assistant" ? (
                      <Markdown content={message.content} />
                    ) : (
                      <p className="user-text">{message.content}</p>
                    )}
                  </div>
                </article>
              ))}
              {pendingHere ? (
                <article className="message" data-role="assistant" aria-label="PXM 1.0 is responding">
                  <div className="message-head mono">
                    <span className="message-author">{MODEL.name}</span>
                    <span className="message-time">generating</span>
                  </div>
                  <div className="message-body">
                    <p className="pending-line">
                      <span className="pending-square" aria-hidden="true" />
                      Working locally. CPU replies can take 10–60 seconds.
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
              {notice.tone === "info" && mode === "remote" ? null : null}
            </div>
          ) : null}

          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              submit(input);
            }}
          >
            <div className="composer-box">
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
                onChange={(event) => setInput(event.target.value.slice(0, LIMITS.promptChars))}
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
                  : "Enter to send · Shift+Enter for a new line · Chats stay on this device"}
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
