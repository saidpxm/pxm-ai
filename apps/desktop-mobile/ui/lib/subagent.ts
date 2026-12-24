import { LIMITS } from "@pxm/model-meta";
import { buildHistory, type ChatTurn } from "./history";
import { composeSystemPrompt, type Skill } from "./skills";
import type { ChatMessage, Conversation } from "./storage";

export const DEFAULT_SUBAGENT_INSTRUCTIONS =
  "You are a focused PXM 1.0 subagent working on one delegated task. Use the conversation context when it helps, but concentrate only on the task. Do useful work independently and return a concise, self-contained result that the main assistant can use directly. Do not ask follow-up questions unless the task is impossible without them.";

export interface SubagentInput {
  task: string;
  instructions: string;
  baseSystemPrompt: string;
  conversation: Conversation | null;
  skills?: ReadonlyArray<Skill>;
  temperature: number;
  topP: number;
  maxTokens: number;
}

export interface SubagentRequest {
  systemPrompt: string;
  messages: ChatTurn[];
  temperature: number;
  topP: number;
  maxTokens: number;
}

/**
 * Builds an isolated subagent request: its own system prompt, a bounded
 * transcript of the current chat as context, and the delegated task as the
 * final user turn. The request still goes through the same local/remote
 * runtime as regular chat.
 */
export function buildSubagentRequest(input: SubagentInput): SubagentRequest {
  const task = input.task.trim().slice(0, LIMITS.promptChars);
  const instructions = (input.instructions.trim() || DEFAULT_SUBAGENT_INSTRUCTIONS).slice(0, 1200);
  const subagentBlock = `\n\n[Subagent mode]\n${instructions}`;
  const base = input.baseSystemPrompt
    .trim()
    .slice(0, Math.max(0, LIMITS.systemPromptChars - subagentBlock.length));
  const systemPrompt = composeSystemPrompt(`${base}${subagentBlock}`, input.skills ?? []);

  const transcript = input.conversation
    ? buildHistory(input.conversation.messages, 8, 6_000).filter(
        (turn) => turn.role === "user" || turn.role === "assistant",
      )
    : [];

  const messages: ChatTurn[] = [...transcript, { role: "user", content: task }];
  return {
    systemPrompt,
    messages,
    temperature: input.temperature,
    topP: input.topP,
    maxTokens: input.maxTokens,
  };
}

/** Plain-text transcript rows used only for building subagent requests/tests. */
export function subagentMessageKind(message: ChatMessage): "chat" | "subagent" {
  return message.kind === "subagent" ? "subagent" : "chat";
}
