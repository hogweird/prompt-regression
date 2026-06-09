import type { ProviderSpec } from "../suite/types.js";
import { MockProvider, type MockOptions } from "./mock.js";
import { OpenAICompatibleProvider, type OpenAIOptions } from "./openai.js";
import { ProviderError, type Provider } from "./types.js";

type Factory = (options: Record<string, unknown>) => Provider;

const factories: Record<string, Factory> = {
  mock: (o) => new MockProvider(o as MockOptions),
  openai: (o) => new OpenAICompatibleProvider(o as OpenAIOptions),
};

/** named provider from the project config: `{ type: openai, baseUrl: ... }` */
export interface ProviderConfig {
  type: string;
  [option: string]: unknown;
}

export type ProviderRegistry = Record<string, ProviderConfig>;

/**
 * Looks the id up in the config's providers first (options from the suite win
 * over the config's), then falls back to the built-in types.
 */
export function createProvider(spec: ProviderSpec, registry: ProviderRegistry = {}): Provider {
  const named = Object.hasOwn(registry, spec.id) ? registry[spec.id] : undefined;
  const type = named?.type ?? spec.id;
  const factory = factories[type];
  if (!factory) {
    const known = [...Object.keys(registry), ...Object.keys(factories)];
    throw new ProviderError(`unknown provider "${spec.id}" (known: ${known.join(", ")})`);
  }
  const { type: _, ...base } = named ?? { type };
  return factory({ ...base, ...spec.options });
}

export const providerTypes = Object.keys(factories);

export { ProviderError } from "./types.js";
export type { CompletionRequest, CompletionResponse, Provider } from "./types.js";
