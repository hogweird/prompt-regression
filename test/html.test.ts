import { describe, expect, it } from "vitest";
import { compare } from "../src/report/compare.js";
import { escapeHtml, renderHtml } from "../src/report/html.js";
import { buildReport } from "../src/report/results.js";
import type { TestResult } from "../src/runner.js";

function result(over: Partial<TestResult>): TestResult {
  return {
    id: "s › c [m t=0]",
    key: "s::c::m::0",
    suite: "s",
    file: "s.yaml",
    case: "c",
    model: "m",
    temperature: 0,
    output: "hello",
    passed: true,
    checks: [],
    latencyMs: 1,
    cached: false,
    ...over,
  };
}

describe("renderHtml", () => {
  it("escapes everything that came from a model or a suite", () => {
    const evil = "<script>alert(1)</script>";
    const r = result({
      case: evil,
      output: evil,
      passed: false,
      checks: [{ type: "judge", pass: false, message: `score 0.2 < 0.7: ${evil}` }],
    });
    const html = renderHtml(buildReport([r], new Date()));
    expect(html).not.toContain("<script>");
    expect(html).toContain(escapeHtml(evil));
    expect(html).toContain("score 0.2 &#60; 0.7");
  });

  it("shows a diff when the output moved", () => {
    const before = result({ output: "line one\nline two" });
    const after = result({ output: "line one\nline 2" });
    const html = renderHtml(buildReport([after], new Date()), { comparison: compare([after], [before]) });
    expect(html).toContain("diff vs baseline");
    expect(html).toContain('<span class="del">line two</span>');
    expect(html).toContain('<span class="ins">line 2</span>');
  });

  it("says so when the output did not move", () => {
    const r = result({});
    const html = renderHtml(buildReport([r], new Date()), { comparison: compare([r], [r]) });
    expect(html).toContain("same output as baseline");
  });
});
