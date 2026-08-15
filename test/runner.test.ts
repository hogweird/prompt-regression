import { describe, expect, it } from "vitest";
import { parseAssertion } from "../src/assertions/index.js";
import { runSuites } from "../src/runner.js";
import { SuiteError } from "../src/suite/load.js";
import type { Suite } from "../src/suite/types.js";

function suite(over: Partial<Suite> = {}): Suite {
  return {
    name: "s",
    file: "s.yaml",
    provider: { id: "mock", options: { responses: [{ match: "ping", reply: "pong" }] } },
    models: ["m"],
    temperatures: [0],
    prompt: "{{q}}",
    vars: {},
    fixtures: {},
    judge: {},
    cases: [
      { name: "ok", vars: { q: "ping" }, assert: [parseAssertion({ equals: "pong" })] },
      { name: "nope", vars: { q: "hello" }, assert: [parseAssertion({ equals: "pong" })] },
    ],
    ...over,
  };
}

describe("runSuites", () => {
  it("runs and checks every instance", async () => {
    const results = await runSuites([suite()], { cacheDir: null });
    expect(results.map((r) => [r.case, r.passed, r.output])).toEqual([
      ["ok", true, "pong"],
      ["nope", false, "hello"],
    ]);
    expect(results[0]!.messages).toEqual([{ role: "user", content: "ping" }]);
    expect(results[0]!.usage).toEqual({ promptTokens: 1, completionTokens: 1 });
  });

  it("reports progress as results come in", async () => {
    const seen: [number, number, string][] = [];
    await runSuites([suite()], {
      cacheDir: null,
      onResult: (r, done, total) => seen.push([done, total, r.case]),
    });
    // completion order is up to the pool, the counter isn't
    expect(seen.map(([done, total]) => `${done}/${total}`)).toEqual(["1/2", "2/2"]);
    expect(seen.map(([, , c]) => c).sort()).toEqual(["nope", "ok"]);
  });

  it("runs requests concurrently", async () => {
    const slow = suite({
      provider: { id: "mock", options: { latencyMs: 50 } },
      models: ["a", "b", "c", "d"],
      temperatures: [0, 1],
      cases: [{ name: "x", vars: { q: "hi" }, assert: [] }],
    });
    const started = performance.now();
    const results = await runSuites([slow], { cacheDir: null, concurrency: 8 });
    expect(results).toHaveLength(8);
    // 8 x 50ms one after another would be 400ms
    expect(performance.now() - started).toBeLessThan(300);
  });

  it("turns provider failures into errored results", async () => {
    const s = suite({
      provider: { id: "openai", options: { baseUrl: "http://127.0.0.1:9/v1", maxRetries: 0 } },
    });
    const [r] = await runSuites([s], { cacheDir: null, filter: "ok" });
    expect(r!.passed).toBe(false);
    expect(r!.error).toMatch(/request to http:\/\/127.0.0.1:9\/v1 failed/);
  });

  it("skip and only", async () => {
    const base = suite();
    const plans: unknown[] = [];
    const skipped = suite({ cases: [{ ...base.cases[0]!, skip: "flaky upstream" }, base.cases[1]!] });
    const r1 = await runSuites([skipped], { cacheDir: null, onPlan: (p) => plans.push(p) });
    expect(r1.map((r) => r.case)).toEqual(["nope"]);

    const only = suite({ name: "o", cases: [base.cases[0]!, { ...base.cases[1]!, only: true }] });
    const r2 = await runSuites([base, only], { cacheDir: null, onPlan: (p) => plans.push(p) });
    expect(r2.map((r) => r.id)).toEqual(["o › nope [m t=0]"]);
    expect(plans).toEqual([
      { selected: 1, skipped: 1, only: false },
      { selected: 1, skipped: 3, only: true },
    ]);
  });

  it("refuses two suites with the same name", async () => {
    await expect(runSuites([suite(), suite({ file: "other.yaml" })], { cacheDir: null })).rejects.toThrow(
      SuiteError,
    );
  });

  it("judges through the judge model", async () => {
    const s = suite({
      judge: { model: "mock-judge" },
      cases: [{ name: "j", vars: { q: "ping" }, assert: [parseAssertion({ judge: "says pong" })] }],
    });
    const [r] = await runSuites([s], { cacheDir: null });
    expect(r!.assertions[0]).toMatchObject({ type: "judge", pass: true, score: 1 });
  });
});
