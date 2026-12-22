import {
  DOWNLOADS,
  LIMITS,
  MODEL,
  MODEL_SYSTEM_PROMPT,
  SAMPLING_DEFAULTS,
} from "@pxm/model-meta";
import { z } from "zod";

const artifactIds = DOWNLOADS.map((item) => item.id) as [
  (typeof DOWNLOADS)[number]["id"],
  ...(typeof DOWNLOADS)[number]["id"][],
];

/** Anonymous download telemetry. No free-form strings, no identifiers. */
export const TelemetrySchema = z
  .object({
    artifact: z.enum(artifactIds),
    version: z.literal(MODEL.version),
    source: z.enum(["web", "desktop", "android"]),
  })
  .strict();

export const TELEMETRY_DEFAULT_SYSTEM_PROMPT = MODEL_SYSTEM_PROMPT;

const ChatMessageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z.string().min(1).max(LIMITS.promptChars),
  })
  .strict();

/**
 * Remote chat payload. The model id is fixed server-side, only user and
 * assistant turns are accepted (a client cannot inject a system role), and
 * unknown fields are rejected by `.strict()`.
 */
export const ChatRequestSchema = z
  .object({
    messages: z.array(ChatMessageSchema).min(1).max(LIMITS.historyMessages),
    systemPrompt: z.string().min(1).max(LIMITS.systemPromptChars).optional(),
    temperature: z.number().min(LIMITS.minTemperature).max(LIMITS.maxTemperature).optional(),
    topP: z.number().min(LIMITS.minTopP).max(LIMITS.maxTopP).optional(),
    maxTokens: z.number().int().min(LIMITS.minTokens).max(LIMITS.maxTokens).optional(),
  })
  .strict()
  .refine(
    (value) => value.messages[value.messages.length - 1]?.role === "user",
    { message: "The last message must be from the user.", path: ["messages"] },
  )
  .refine(
    (value) => value.messages.reduce((total, message) => total + message.content.length, 0) <= 24_000,
    { message: "Conversation is too long.", path: ["messages"] },
  );

export type TelemetryInput = z.infer<typeof TelemetrySchema>;
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const ChatOptionsSchema = z
  .object({
    temperature: z.number(),
    topP: z.number(),
    maxTokens: z.number().int(),
  })
  .strict();

export type ChatOptions = z.infer<typeof ChatOptionsSchema>;

export const DEFAULT_CHAT_OPTIONS: ChatOptions = {
  temperature: SAMPLING_DEFAULTS.temperature,
  topP: SAMPLING_DEFAULTS.topP,
  maxTokens: SAMPLING_DEFAULTS.maxTokens,
};

/** Upstream Ollama-compatible chat response; unknown fields are ignored, content is required. */
export const UpstreamChatResponseSchema = z.object({
  message: z.object({
    content: z.string(),
  }),
});

/** Query string for GET endpoints: no parameters are accepted. */
export const EmptyQuerySchema = z.object({}).strict();

export function safeQueryKeys(url: string): string[] {
  try {
    return [...new URL(url).searchParams.keys()];
  } catch {
    return [];
  }
}
