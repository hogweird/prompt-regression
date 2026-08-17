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
    assertions: [],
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
      assertions: [{ type: "judge", pass: false, message: `score 0.2 < 0.7: ${evil}` }],
    });
    const html = renderHtml(buildReport([r], new Date()));
    expect(html).not.toContain("<script>alert");
    expect(html).toContain(escapeHtml(evil));
    expect(html).toContain("score 0.2 &#60; 0.7");
  });

  it("shows a diff when the output moved", () => {
    const before = result({ output: "line one\nline two" });
    const after = result({ output: "line one\nline 2" });
    const html = renderHtml(buildReport([after], new Date()), { comparison: compare([after], [before]) });
    expect(html).toContain("diff vs baseline");
    expect(html).toContain("line one\nline <del>two</del><ins>2</ins>");
  });

  it("shows the prompt when the result has it", () => {
    const r = result({
      messages: [
        { role: "system", content: "be <nice>" },
        { role: "user", content: "hi" },
      ],
    });
    const html = renderHtml(buildReport([r], new Date()));
    expect(html).toContain(
      '<summary>prompt</summary><div class="role">system</div><pre>be &#60;nice&#62;</pre>',
    );
    expect(renderHtml(buildReport([result({})], new Date()))).not.toContain("<summary>prompt</summary>");
  });

  it("shows token usage when there is some", () => {
    const html = renderHtml(
      buildReport([result({ usage: { promptTokens: 12, completionTokens: 3 } })], new Date()),
    );
    expect(html).toContain("12+3 tok");
  });

  it("says so when the output did not move", () => {
    const r = result({});
    const html = renderHtml(buildReport([r], new Date()), { comparison: compare([r], [r]) });
    expect(html).toContain("same output as baseline");
  });
});

describe("renderHtml grid", () => {
  it("lays cases out against model x temperature and marks regressions", () => {
    const rs = [
      result({ key: "s::c::a::0", model: "a", temperature: 0 }),
      result({ key: "s::c::b::0", model: "b", temperature: 0, passed: false }),
    ];
    const base = [rs[0]!, { ...rs[1]!, passed: true }];
    const html = renderHtml(buildReport(rs, new Date()), { comparison: compare(rs, base) });
    expect(html).toContain("<th>a t=0</th><th>b t=0</th>");
    expect(html).toMatch(/class="cell fail regressed"[^>]*title="fail \(regressed\)"/);
    const why = result({
      passed: false,
      assertions: [{ type: "regex", pass: false, message: 'no "x" <here>' }],
    });
    expect(renderHtml(buildReport([why], new Date()))).toContain(
      'title="fail: no &#34;x&#34; &#60;here&#62;"',
    );
    expect(html).toContain('data-change="regressed" data-regression');
    expect(html).toContain('data-show="regressions"');
  });

  it("adds a pass rate per column when there are several cases", () => {
    const rs = [
      result({ key: "s::a::m::0", case: "a" }),
      result({ key: "s::b::m::0", case: "b", passed: false }),
      result({ key: "s::c::m::0", case: "c" }),
    ];
    const html = renderHtml(buildReport(rs, new Date()));
    expect(html).toContain('<tfoot><tr><td>pass rate</td><td class="rate low">67%</td></tr></tfoot>');
    expect(renderHtml(buildReport([rs[0]!], new Date()))).not.toContain("<tfoot>");
  });

  it("lists removed cases", () => {
    const gone = result({ key: "s::old::m::0", id: "s › old [m t=0]" });
    const html = renderHtml(buildReport([result({})], new Date()), {
      comparison: compare([result({})], [result({}), gone]),
    });
    expect(html).toContain("removed since baseline");
    expect(html).toContain("s › old [m t=0]");
  });
});
