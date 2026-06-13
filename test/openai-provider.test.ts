import { describe, expect, it, vi } from "vitest";
import { OpenAICompatibleProvider } from "../src/providers/openai.js";
import { ProviderError } from "../src/providers/types.js";

function fakeFetch(status: number, body: unknown) {
  return vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
}

const ok = {
  choices: [{ message: { role: "assistant", content: "hello back" } }],
  usage: { prompt_tokens: 7, completion_tokens: 2 },
};

describe("OpenAICompatibleProvider", () => {
  it("posts a chat completion and reads the first choice", async () => {
    const f = fakeFetch(200, ok);
    const p = new OpenAICompatibleProvider({ baseUrl: "http://llm.local/v1/", apiKey: "k" }, f);
    const res = await p.complete({
      model: "m",
      messages: [{ role: "user", content: "hi" }],
      temperature: 0.2,
    });

    expect(res).toEqual({ text: "hello back", usage: { promptTokens: 7, completionTokens: 2 } });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("http://llm.local/v1/chat/completions");
    expect((init!.headers as Record<string, string>).authorization).toBe("Bearer k");
    expect(JSON.parse(init!.body as string)).toMatchObject({ model: "m", temperature: 0.2 });
  });

  it("skips the auth header without a key", async () => {
    const f = fakeFetch(200, ok);
    const p = new OpenAICompatibleProvider({ baseUrl: "http://llm.local/v1", apiKey: "" }, f);
    await p.complete({ model: "m", messages: [] });
    expect((f.mock.calls[0]![1]!.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it("turns http errors into ProviderError with the body", async () => {
    const p = new OpenAICompatibleProvider({ baseUrl: "http://x/v1" }, fakeFetch(400, "model not found"));
    await expect(p.complete({ model: "m", messages: [] })).rejects.toThrow(/400.*model not found/);
  });

  it("rejects responses without content", async () => {
    const p = new OpenAICompatibleProvider({ baseUrl: "http://x/v1" }, fakeFetch(200, { choices: [] }));
    await expect(p.complete({ model: "m", messages: [] })).rejects.toBeInstanceOf(ProviderError);
  });

  it("cacheId includes the endpoint", () => {
    const f = fakeFetch(200, ok);
    expect(new OpenAICompatibleProvider({ baseUrl: "http://a/v1/" }, f).cacheId).toBe("openai:http://a/v1");
  });

  it("needs a base url", () => {
    vi.stubEnv("OPENAI_BASE_URL", "");
    expect(() => new OpenAICompatibleProvider()).toThrow(/OPENAI_BASE_URL/);
    vi.unstubAllEnvs();
  });
});
