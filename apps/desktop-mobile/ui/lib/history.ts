import { LIMITS } from "@pxm/model-meta";
import type { ChatMessage, Conversation } from "./storage";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface StoredTurn extends ChatTurn {
  id: string;
  createdAt: number;
}

/** Total characters the relay backend accepts for one remote chat request. */
export const REMOTE_HISTORY_CHAR_BUDGET = 22_000;

/**
 * Keeps the most recent turns within the message-count and character budgets.
 * The newest turn is always kept even if it alone exhausts the budget.
 */
export function buildHistory(
  messages: ReadonlyArray<StoredTurn>,
  maxMessages: number = LIMITS.historyMessages,
  maxTotalChars: number = REMOTE_HISTORY_CHAR_BUDGET,
): ChatTurn[] {
  const recent = messages
    .filter((message) => message.role === "user" || message.role === "assistant")
    .slice(-maxMessages)
    .map(({ role, content }) => ({
      role,
      content: content.trim().slice(0, LIMITS.promptChars),
    }))
    .filter((message) => message.content.length > 0);

  let total = recent.reduce((sum, message) => sum + message.content.length, 0);
  let start = 0;
  while (total > maxTotalChars && recent.length - start > 1) {
    total -= recent[start]!.content.length;
    start += 1;
  }
  return recent.slice(start);
}

/** First line of the prompt, whitespace-collapsed and bounded, for history rows. */
export function conversationTitle(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return "New chat";
  return collapsed.length > 48 ? `${collapsed.slice(0, 47).trimEnd()}…` : collapsed;
}

/**
 * Creates a new conversation that branches from an existing one up to and
 * including the chosen message. Returns null when the message is missing.
 */
export function forkConversation(
  conversation: Conversation,
  messageId: string,
  now: number = Date.now(),
): Conversation | null {
  const index = conversation.messages.findIndex((message) => message.id === messageId);
  if (index === -1) return null;
  const messages: ChatMessage[] = conversation.messages.slice(0, index + 1).map((message) => ({
    ...message,
    id: makeId("msg"),
  }));
  const rawTitle = `Fork · ${conversation.title}`;
  return {
    id: makeId("conv"),
    title: rawTitle.length > 80 ? `${rawTitle.slice(0, 79).trimEnd()}…` : rawTitle,
    messages,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

/** Formats a byte count with binary units. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[unit]}`;
}

/** Formats a percent for flat progress bars, clamped to 0–100. */
export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}
