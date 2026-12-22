import { z } from "zod";
import { RuntimeError } from "./errors";
import type { ChatTurn } from "./history";

/**
 * Remote mode is opt-in. Only an HTTPS origin (no path, query, credentials or
 * fragment) is accepted; plain HTTP endpoints are refused even on localhost.
 */
export function validateRemoteEndpoint(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  if (url.port && url.port !== "443") return null;
  return url.origin;
}

export interface RemoteChatRequest {
  messages: ChatTurn[];
  systemPrompt: string;
  temperature: number;
  topP: number;
  maxTokens: number;
}

export interface RemoteChatResult {
  content: string;
  model: string;
}

const HealthSchema = z
  .object({
    data: z
      .object({
        status: z.literal("ok"),
        version: z.string().min(1).max(32),
      })
      .strict(),
    meta: z.object({ requestId: z.string().min(1).max(128) }).strict(),
  })
  .strict();

const ChatEnvelopeSchema = z
  .object({
    data: z
      .object({
        content: z.string().min(1).max(64_000),
        model: z.string().min(1).max(128),
      })
      .strict(),
    meta: z.object({ requestId: z.string().min(1).max(128) }).strict(),
  })
  .strict();

function friendlyStatus(status: number): RuntimeError {
  if (status === 401 || status === 403) return new RuntimeError("REMOTE_AUTH");
  if (status === 404) return new RuntimeError("REMOTE_DISABLED");
  if (status === 429) return new RuntimeError("REMOTE_RATE_LIMIT");
  if (status === 400 || status === 413 || status === 415) return new RuntimeError("REMOTE_CONFIG");
  return new RuntimeError("REMOTE_ERROR");
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let total = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new RuntimeError("REMOTE_ERROR");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/** Probes a remote endpoint's public health route. Sends no prompt and no token. */
export async function probeRemote(endpoint: string): Promise<{ version: string }> {
  const origin = validateRemoteEndpoint(endpoint);
  if (!origin) throw new RuntimeError("REMOTE_CONFIG");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(`${origin}/v1/health`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw friendlyStatus(response.status);
    }
    const parsed = HealthSchema.safeParse(JSON.parse(await readLimitedText(response, 8 * 1024)));
    if (!parsed.success || parsed.data.data.status !== "ok") throw new RuntimeError("REMOTE_ERROR");
    return { version: parsed.data.data.version };
  } catch (error) {
    if (error instanceof RuntimeError) throw error;
    if (controller.signal.aborted) throw new RuntimeError("REMOTE_CONFIG", "The remote endpoint did not answer in time.");
    throw new RuntimeError("REMOTE_CONFIG");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls POST /v1/chat on a user-opted-in relay backend. The bearer token lives
 * in memory only; no response body or error text from the server is surfaced.
 */
export async function remoteChat(
  endpoint: string,
  token: string,
  request: RemoteChatRequest,
  signal?: AbortSignal,
): Promise<RemoteChatResult> {
  const origin = validateRemoteEndpoint(endpoint);
  if (!origin) throw new RuntimeError("REMOTE_CONFIG");

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) throw new RuntimeError("ABORTED");
    signal.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), 90_000);

  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;

    const response = await fetch(`${origin}/v1/chat`, {
      method: "POST",
      headers,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
      body: JSON.stringify({
        messages: request.messages,
        systemPrompt: request.systemPrompt,
        temperature: request.temperature,
        topP: request.topP,
        maxTokens: request.maxTokens,
      }),
    });

    if (!response.ok) {
      // The body is discarded unread: upstream messages are never shown or logged.
      await response.body?.cancel().catch(() => undefined);
      throw friendlyStatus(response.status);
    }

    const parsed = ChatEnvelopeSchema.safeParse(
      JSON.parse(await readLimitedText(response, 128 * 1024)),
    );
    if (!parsed.success) throw new RuntimeError("REMOTE_ERROR");
    return { content: parsed.data.data.content.trim(), model: parsed.data.data.model };
  } catch (error) {
    if (error instanceof RuntimeError) throw error;
    if (signal?.aborted) throw new RuntimeError("ABORTED");
    if (controller.signal.aborted) {
      throw new RuntimeError("REMOTE_ERROR", "The remote endpoint did not answer in time.");
    }
    throw new RuntimeError("REMOTE_CONFIG");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
