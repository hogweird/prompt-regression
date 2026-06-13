import { describe, expect, it, vi } from "vitest";
import { createProvider, ProviderError } from "../src/providers/index.js";
import { MockProvider } from "../src/providers/mock.js";
import { OpenAICompatibleProvider } from "../src/providers/openai.js";

describe("createProvider", () => {
  it("builds the built-in types by id", () => {
    expect(createProvider({ id: "mock", options: {} })).toBeInstanceOf(MockProvider);
    expect(createProvider({ id: "openai", options: { baseUrl: "http://x/v1" } })).toBeInstanceOf(
      OpenAICompatibleProvider,
    );
  });

  it("resolves named providers, suite options win", async () => {
    const registry = {
      canned: { type: "mock", fallback: "from config" },
      local: { type: "openai", baseUrl: "http://localhost:9999/v1" },
    };
    const canned = createProvider({ id: "canned", options: {} }, registry);
    expect((await canned.complete({ model: "m", messages: [] })).text).toBe("from config");
    const override = createProvider({ id: "canned", options: { fallback: "from suite" } }, registry);
    expect((await override.complete({ model: "m", messages: [] })).text).toBe("from suite");
    expect(createProvider({ id: "local", options: {} }, registry).cacheId).toBe(
      "openai:http://localhost:9999/v1",
    );
  });

  it("reads the key from apiKeyEnv", async () => {
    vi.stubEnv("MY_LLM_KEY", "secret-from-env");
    const f = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) =>
      Response.json({ choices: [{ message: { content: "ok" } }] }),
    );
    const p = new OpenAICompatibleProvider(
      { baseUrl: "http://x/v1", apiKeyEnv: "MY_LLM_KEY", headers: { "x-a": "b" } },
      f,
    );
    await p.complete({ model: "m", messages: [] });
    const headers = f.mock.calls[0]![1]!.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer secret-from-env");
    expect(headers["x-a"]).toBe("b");
    vi.unstubAllEnvs();
  });

  it("lists what it knows on a typo", () => {
    expect(() => createProvider({ id: "mokc", options: {} }, { local: { type: "mock" } })).toThrow(
      ProviderError,
    );
    expect(() => createProvider({ id: "mokc", options: {} }, { local: { type: "mock" } })).toThrow(
      /known: local, mock, openai/,
    );
  });
});
