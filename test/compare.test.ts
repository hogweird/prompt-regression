import { describe, expect, it } from "vitest";
import { compare } from "../src/report/compare.js";
import type { TestResult } from "../src/runner.js";

function result(key: string, passed: boolean, output = "out"): TestResult {
  return {
    id: key,
    key,
    suite: "s",
    file: "s.yaml",
    case: key,
    model: "m",
    temperature: 0,
    output,
    passed,
    assertions: [],
    latencyMs: 1,
    cached: false,
  };
}

describe("compare", () => {
  it("classifies every kind of change", () => {
    const baseline = [
      result("same", true),
      result("drift", true, "old"),
      result("broke", true),
      result("healed", false),
      result("meh", false),
      result("gone", true),
    ];
    const current = [
      result("same", true),
      result("drift", true, "new"),
      result("broke", false),
      result("healed", true),
      result("meh", false),
      result("fresh", true),
      result("fresh-broken", false),
    ];
    const cmp = compare(current, baseline);
    expect(Object.fromEntries(cmp.changes.map((c) => [c.key, c.kind]))).toEqual({
      same: "unchanged",
      drift: "changed",
      broke: "regressed",
      healed: "fixed",
      meh: "still-failing",
      fresh: "new",
      "fresh-broken": "new",
      gone: "removed",
    });
    expect(cmp.counts).toMatchObject({ new: 2, removed: 1, regressed: 1 });
  });

  it("new failing cases are regressions, still-failing ones are not", () => {
    const cmp = compare([result("a", false), result("b", false)], [result("b", false)]);
    expect(cmp.regressions.map((c) => c.key)).toEqual(["a"]);
  });

  it("removed cases come last", () => {
    const cmp = compare([result("b", true)], [result("a", true), result("b", true)]);
    expect(cmp.changes.map((c) => c.kind)).toEqual(["unchanged", "removed"]);
  });
});
