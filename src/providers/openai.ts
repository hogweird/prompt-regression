import type { CompletionRequest, CompletionResponse, Provider } from "./types.js";
import { ProviderError } from "./types.js";

export interface OpenAIOptions {
  /** e.g. http://localhost:8080/v1 — defaults to $OPENAI_BASE_URL */
  baseUrl?: string;
  /** defaults to $OPENAI_API_KEY; optional, local servers usually don't care */
  apiKey?: string;
  timeoutMs?: number;
}

interface ChatCompletion {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * Anything that speaks POST /chat/completions: hosted APIs, vLLM, llama.cpp's
 * server, Ollama's compat endpoint, etc.
 */
export class OpenAICompatibleProvider implements Provider {
  readonly id = "openai";
  readonly cacheId: string;
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;

  constructor(
    options: OpenAIOptions = {},
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {
    const baseUrl = options.baseUrl ?? process.env.OPENAI_BASE_URL;
    if (!baseUrl) {
      throw new ProviderError("openai provider: set OPENAI_BASE_URL (e.g. http://localhost:8080/v1)");
    }
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.cacheId = `openai:${this.baseUrl}`;
    this.apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  async complete(req: CompletionRequest): Promise<CompletionResponse> {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;

    const body = {
      model: req.model,
      messages: req.messages,
      temperature: req.temperature,
      max_tokens: req.maxTokens,
      // TODO: tools / tool_choice once there's an assertion type that can look at tool calls
    };

    const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new ProviderError(`${res.status} ${res.statusText} from ${this.baseUrl}: ${detail.slice(0, 300)}`);
    }

    // streaming: not worth it, we only look at the final text anyway
    // if (req.stream) {
    //   const reader = res.body!.getReader();
    //   let text = "";
    //   for (;;) {
    //     const { done, value } = await reader.read();
    //     if (done) break;
    //     text += parseSseChunk(value);
    //   }
    //   return { text };
    // }

    const data = (await res.json()) as ChatCompletion;
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new ProviderError("response has no choices[0].message.content");
    return {
      text,
      usage: data.usage && {
        promptTokens: data.usage.prompt_tokens ?? 0,
        completionTokens: data.usage.completion_tokens ?? 0,
      },
    };
  }
}
