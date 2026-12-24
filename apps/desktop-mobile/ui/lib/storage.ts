import { LIMITS, MODEL_SYSTEM_PROMPT, SAMPLING_DEFAULTS } from "@pxm/model-meta";
import { z } from "zod";
import { validateRemoteEndpoint } from "./remote";

export type InferenceMode = "local" | "remote";

export interface Settings {
  systemPrompt: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  mode: InferenceMode;
  remoteEndpoint: string;
  sidebarCollapsed: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  /** "subagent" marks a result produced by a delegated subagent run. */
  kind?: "chat" | "subagent";
  /** The delegated task, stored for subagent result messages. */
  task?: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export const STORAGE_KEYS = {
  settings: "pxm-client-settings-v1",
  conversations: "pxm-client-conversations-v1",
} as const;

export const MAX_STORED_CONVERSATIONS = 50;
const MAX_STORED_MESSAGES = 200;
const MAX_STORED_CONTENT = 60_000;

export const DEFAULT_SETTINGS: Settings = {
  systemPrompt: MODEL_SYSTEM_PROMPT,
  temperature: SAMPLING_DEFAULTS.temperature,
  topP: SAMPLING_DEFAULTS.topP,
  maxTokens: SAMPLING_DEFAULTS.maxTokens,
  mode: "local",
  remoteEndpoint: "",
  sidebarCollapsed: false,
};

const SettingsSchema = z
  .object({
    systemPrompt: z.string().min(1).max(LIMITS.systemPromptChars),
    temperature: z.number().min(LIMITS.minTemperature).max(LIMITS.maxTemperature),
    topP: z.number().min(LIMITS.minTopP).max(LIMITS.maxTopP),
    maxTokens: z.number().int().min(LIMITS.minTokens).max(LIMITS.maxTokens),
    mode: z.enum(["local", "remote"]),
    remoteEndpoint: z
      .string()
      .max(300)
      .refine((value) => value === "" || validateRemoteEndpoint(value) !== null),
    sidebarCollapsed: z.boolean(),
  })
  .strict();

const MessageSchema = z
  .object({
    id: z.string().min(1).max(96),
    role: z.enum(["user", "assistant"]),
    content: z.string().min(1).max(MAX_STORED_CONTENT),
    createdAt: z.number().int().nonnegative(),
    kind: z.enum(["chat", "subagent"]).optional(),
    task: z.string().min(1).max(LIMITS.promptChars).optional(),
  })
  .strict();

const ConversationSchema = z
  .object({
    id: z.string().min(1).max(96),
    title: z.string().min(1).max(80),
    messages: z.array(MessageSchema).max(MAX_STORED_MESSAGES),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();

const ConversationsSchema = z.array(ConversationSchema).max(MAX_STORED_CONVERSATIONS * 2);

function storage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Parses stored settings, falling back to model defaults when absent or invalid. */
export function parseSettings(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = SettingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function parseConversations(raw: string | null): Conversation[] {
  if (!raw) return [];
  try {
    const parsed = ConversationsSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return [];
    return parsed.data.slice(0, MAX_STORED_CONVERSATIONS);
  } catch {
    return [];
  }
}

export function loadSettings(): Settings {
  try {
    return parseSettings(storage()?.getItem(STORAGE_KEYS.settings) ?? null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    storage()?.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  } catch {
    // Storage may be full or unavailable; the session keeps working in memory.
  }
}

export function loadConversations(): Conversation[] {
  try {
    return parseConversations(storage()?.getItem(STORAGE_KEYS.conversations) ?? null);
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  try {
    const bounded = conversations.slice(0, MAX_STORED_CONVERSATIONS).map((conversation) => ({
      ...conversation,
      messages: conversation.messages.slice(-MAX_STORED_MESSAGES).map((message) => ({
        ...message,
        content: message.content.slice(0, MAX_STORED_CONTENT),
      })),
    }));
    storage()?.setItem(STORAGE_KEYS.conversations, JSON.stringify(bounded));
  } catch {
    // Ignore quota or privacy-mode errors. Nothing leaves the device.
  }
}
