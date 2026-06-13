import { describe, expect, it } from "vitest";
import { judgePrompt, parseVerdict } from "../src/assertions/judge.js";
import { heuristicJudge, MockProvider } from "../src/providers/mock.js";

const user = (content: string) => ({ model: "m", messages: [{ role: "user" as const, content }] });

describe("MockProvider", () => {
  it("echoes by default", async () => {
    expect((await new MockProvider().complete(user("ping"))).text).toBe("ping");
  });

  it("first matching rule wins, model filter applies", async () => {
    const p = new MockProvider({
      responses: [
        { match: "refund", reply: "big model refund", model: "big" },
        { match: "/REFUND/i", reply: "refund ok" },
      ],
      fallback: "dunno",
    });
    expect((await p.complete(user("a refund please"))).text).toBe("refund ok");
    expect((await p.complete({ ...user("a refund please"), model: "big" })).text).toBe("big model refund");
    expect((await p.complete(user("hello"))).text).toBe("dunno");
  });

  it("fake sampling: t=0 is stable, t>0 spreads over replies deterministically", async () => {
    const p = new MockProvider({ responses: [{ match: "q", replies: ["a", "b", "c"] }] });
    const ask = async (model: string, temperature: number) =>
      (await p.complete({ ...user(`q ${model}`), model, temperature })).text;

    for (const m of ["m1", "m2", "m3"]) expect(await ask(m, 0)).toBe("a");
    const hot = await Promise.all(Array.from({ length: 12 }, (_, i) => ask(`m${i}`, 0.9)));
    expect(new Set(hot).size).toBeGreaterThan(1);
    expect(await ask("m5", 0.9)).toBe(hot[5]);
  });

  it("cacheId follows the canned replies", () => {
    const a = new MockProvider({ responses: [{ match: "x", reply: "1" }] });
    const b = new MockProvider({ responses: [{ match: "x", reply: "2" }] });
    expect(a.cacheId).not.toBe(b.cacheId);
    expect(a.cacheId).toBe(new MockProvider({ responses: [{ reply: "1", match: "x" }] }).cacheId);
  });

  it("reports rough token usage", async () => {
    const res = await new MockProvider().complete(user("one two three"));
    expect(res.usage).toEqual({ promptTokens: 3, completionTokens: 3 });
  });
});

describe("heuristicJudge", () => {
  const rubric = "- apologises for the delay\n- gives a tracking number\n- offers a refund";

  it("scores by rubric coverage", () => {
    const out = "We apologise for the delay. Your tracking number is LH-1.";
    const v = parseVerdict(heuristicJudge(judgePrompt(rubric, "where is it", out))!);
    expect(v.score).toBeCloseTo(0.67);
    expect(v.reason).toBe("missing: offers a refund");
  });

  it("full marks when everything is there", () => {
    const out = "Apologies for the delay! Tracking number LH-1, and we have refunded the shipping.";
    expect(parseVerdict(heuristicJudge(judgePrompt(rubric, "", out))!).score).toBe(1);
  });

  it("is what *judge* models answer with", async () => {
    const p = new MockProvider();
    const res = await p.complete({
      ...user(judgePrompt("mentions Norway", "", "We ship to Norway")),
      model: "mock-judge",
    });
    expect(parseVerdict(res.text).score).toBe(1);
  });

  it("ordinary rules don't answer judge prompts", async () => {
    const p = new MockProvider({
      responses: [
        { match: "Norway", reply: "We ship to Norway" },
        { match: "always", reply: '{"score": 0.1}', model: "strict-judge" },
      ],
    });
    const prompt = judgePrompt("mentions Norway", "Do you ship to Norway?", "We ship to Norway");
    expect(parseVerdict((await p.complete({ ...user(prompt), model: "mock-judge" })).text).score).toBe(1);
    const scripted = await p.complete({ ...user(prompt + " always"), model: "strict-judge" });
    expect(parseVerdict(scripted.text).score).toBe(0.1);
  });

  it("ignores prompts that are not judge prompts", () => {
    expect(heuristicJudge("hello")).toBeUndefined();
  });
});

describe("parseVerdict", () => {
  it("handles fences, chatter and 0-10 scales", () => {
    expect(parseVerdict('```json\n{"score": 0.8, "reason": "ok"}\n```')).toEqual({
      score: 0.8,
      reason: "ok",
    });
    expect(parseVerdict('Sure! Here is my verdict: {"score": 7} hope that helps').score).toBe(0.7);
    expect(parseVerdict('{"pass": true}').score).toBe(1);
  });

  it("throws on garbage", () => {
    expect(() => parseVerdict("looks good to me")).toThrow(/no JSON/);
    expect(() => parseVerdict('{"verdict": "good"}')).toThrow(/no numeric score/);
  });
});
