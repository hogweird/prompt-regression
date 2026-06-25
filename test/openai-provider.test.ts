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

  describe("retries", () => {
    const req = { model: "m", messages: [] };
    const seq = (...responses: (Response | Error)[]) => {
      const f = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => {
        const next = responses.shift();
        if (!next) throw new Error("no more responses");
        if (next instanceof Error) throw next;
        return next;
      });
      return f;
    };
    const status = (code: number, headers: Record<string, string> = {}) =>
      new Response("busy", { status: code, headers });

    it("retries 429 and 503, then succeeds", async () => {
      const waits: number[] = [];
      const f = seq(status(429), status(503), Response.json(ok));
      const p = new OpenAICompatibleProvider({ baseUrl: "http://x/v1", retryBaseMs: 100 }, f, async (ms) => {
        waits.push(ms);
      });
      expect((await p.complete(req)).text).toBe("hello back");
      expect(f).toHaveBeenCalledTimes(3);
      expect(waits[0]).toBeGreaterThanOrEqual(75);
      expect(waits[0]).toBeLessThanOrEqual(125);
      expect(waits[1]).toBeGreaterThanOrEqual(150);
      expect(waits[1]).toBeLessThanOrEqual(250);
    });

    it("uses retry-after when the server sends one", async () => {
      const waits: number[] = [];
      const f = seq(status(429, { "retry-after": "3" }), Response.json(ok));
      const p = new OpenAICompatibleProvider({ baseUrl: "http://x/v1" }, f, async (ms) => {
        waits.push(ms);
      });
      await p.complete(req);
      expect(waits).toEqual([3000]);
    });

    it("retries network errors and gives up after maxRetries", async () => {
      const f = seq(new TypeError("fetch failed"), new TypeError("fetch failed"));
      const p = new OpenAICompatibleProvider({ baseUrl: "http://x/v1", maxRetries: 1 }, f, async () => {});
      await expect(p.complete(req)).rejects.toThrow(/request to http:\/\/x\/v1 failed: fetch failed/);
      expect(f).toHaveBeenCalledTimes(2);
    });

    it("does not retry 4xx client errors", async () => {
      const f = seq(status(401), Response.json(ok));
      const p = new OpenAICompatibleProvider({ baseUrl: "http://x/v1" }, f, async () => {});
      await expect(p.complete(req)).rejects.toThrow(/^401/);
      expect(f).toHaveBeenCalledTimes(1);
    });

    it("returns the last error response when retries run out", async () => {
      const f = seq(status(500), status(500), status(500));
      const p = new OpenAICompatibleProvider({ baseUrl: "http://x/v1" }, f, async () => {});
      await expect(p.complete(req)).rejects.toThrow(/^500.*busy/);
      expect(f).toHaveBeenCalledTimes(3);
    });
  });

  it("needs a base url", () => {
    vi.stubEnv("OPENAI_BASE_URL", "");
    expect(() => new OpenAICompatibleProvider()).toThrow(/OPENAI_BASE_URL/);
    vi.unstubAllEnvs();
  });
});
