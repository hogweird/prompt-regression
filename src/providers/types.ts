import type { Message } from "../suite/types.js";

export interface CompletionRequest {
  model: string;
  messages: Message[];
  temperature?: number;
  maxTokens?: number;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
}

export interface CompletionResponse {
  text: string;
  usage?: Usage;
}

export interface Provider {
  readonly id: string;
  /**
   * Goes into the response cache key. Must change whenever the same request
   * could get a different answer: other endpoint, other canned replies, ...
   */
  readonly cacheId: string;
  complete(req: CompletionRequest): Promise<CompletionResponse>;
}

export class ProviderError extends Error {}
