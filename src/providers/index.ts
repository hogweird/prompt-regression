import type { ProviderSpec } from "../suite/types.js";
import { MockProvider, type MockOptions } from "./mock.js";
import { OpenAICompatibleProvider, type OpenAIOptions } from "./openai.js";
import { ProviderError, type Provider } from "./types.js";

type Factory = (options: Record<string, unknown>) => Provider;

const factories: Record<string, Factory> = {
  mock: (o) => new MockProvider(o as MockOptions),
  openai: (o) => new OpenAICompatibleProvider(o as OpenAIOptions),
};

export function createProvider(spec: ProviderSpec): Provider {
  const factory = factories[spec.id];
  if (!factory) {
    throw new ProviderError(`unknown provider "${spec.id}" (known: ${Object.keys(factories).join(", ")})`);
  }
  return factory(spec.options);
}

export { ProviderError } from "./types.js";
export type { CompletionRequest, CompletionResponse, Provider } from "./types.js";
