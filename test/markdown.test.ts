import { describe, expect, it } from "vitest";
import { compare } from "../src/report/compare.js";
import { renderMarkdown } from "../src/report/markdown.js";
import { buildReport } from "../src/report/results.js";
import type { TestResult } from "../src/runner.js";

function result(key: string, passed: boolean, message = 'missing "x"'): TestResult {
  return {
    id: `s › ${key} [m t=0]`,
    key,
    suite: "s",
    file: "s.yaml",
    case: key,
    model: "m",
    temperature: 0,
    output: "",
    passed,
    assertions: [{ type: "contains", pass: passed, message }],
    latencyMs: 0,
    cached: false,
  };
}

describe("renderMarkdown", () => {
  it("summarises without a baseline", () => {
    const md = renderMarkdown(buildReport([result("a", true), result("b", false)], new Date()));
    expect(md).toContain("### prompt-regression: 1 passed, 1 failed");
    expect(md).toContain("| s | 1 | 1 |");
    expect(md).toContain("<summary>Failures: 1</summary>");
    expect(md).toContain('- s › b \\[m t=0\\] — contains: missing "x"');
  });

  it("puts regressions first and keeps old failures folded", () => {
    const base = [result("a", true), result("b", false)];
    const now = [result("a", false), result("b", false)];
    const md = renderMarkdown(buildReport(now, new Date()), compare(now, base));
    expect(md).toContain("**vs baseline:** 1 regressed");
    expect(md).toMatch(/#### Regressions\n\n- s › a/);
    expect(md).toContain("already failing in the baseline): 1");
  });

  it("escapes table and html breakers", () => {
    const md = renderMarkdown(buildReport([result("x|y", false, "<b>\nhi`")], new Date()));
    expect(md).toContain("x\\|y");
    expect(md).toContain("\\<b\\> hi\\`");
  });
});
