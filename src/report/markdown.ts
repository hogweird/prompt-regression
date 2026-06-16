import type { TestResult } from "../runner.js";
import type { Comparison } from "./compare.js";
import type { RunReport } from "./results.js";

// enough to keep a cell or a list item from breaking out of its markdown
function md(s: string): string {
  return s.replace(/[\\`*_|<>[\]]/g, (c) => `\\${c}`).replace(/\s*\n\s*/g, " ");
}

function firstFailure(r: TestResult): string {
  if (r.error) return `error: ${r.error}`;
  const a = r.assertions.find((x) => !x.pass);
  return a ? `${a.type}: ${a.message}` : "failed";
}

function line(r: TestResult): string {
  const why = firstFailure(r);
  return `- ${md(r.id)} — ${md(why.length > 200 ? why.slice(0, 197) + "..." : why)}`;
}

/** Short summary for PR checks / $GITHUB_STEP_SUMMARY. The HTML report has the details. */
export function renderMarkdown(report: RunReport, comparison?: Comparison): string {
  const { summary, results } = report;
  const out: string[] = [];
  const status = summary.failed
    ? `${summary.passed} passed, ${summary.failed} failed`
    : `all ${summary.total} passed`;
  out.push(`### prompt-regression: ${status}`, "");

  const suites = new Map<string, { passed: number; failed: number }>();
  for (const r of results) {
    const s = suites.get(r.suite) ?? { passed: 0, failed: 0 };
    if (r.passed) s.passed++;
    else s.failed++;
    suites.set(r.suite, s);
  }
  out.push("| suite | passed | failed |", "| --- | ---: | ---: |");
  for (const [name, s] of suites) out.push(`| ${md(name)} | ${s.passed} | ${s.failed} |`);
  out.push("");

  if (comparison) {
    const c = comparison.counts;
    const parts = [
      c.regressed && `${c.regressed} regressed`,
      c.fixed && `${c.fixed} fixed`,
      c.changed && `${c.changed} changed output`,
      c.new && `${c.new} new`,
      c.removed && `${c.removed} removed`,
    ].filter(Boolean);
    out.push(`**vs baseline:** ${parts.length ? parts.join(", ") : "no changes"}`, "");
    if (comparison.regressions.length) {
      out.push("#### Regressions", "");
      for (const ch of comparison.regressions) if (ch.current) out.push(line(ch.current));
      out.push("");
    }
  }

  const regressed = new Set(comparison?.regressions.map((c) => c.key));
  const otherFailures = results.filter((r) => !r.passed && !regressed.has(r.key));
  if (otherFailures.length) {
    const label = comparison ? "Other failures (already failing in the baseline)" : "Failures";
    out.push(`<details><summary>${label}: ${otherFailures.length}</summary>`, "");
    for (const r of otherFailures) out.push(line(r));
    out.push("", "</details>", "");
  }
  return out.join("\n");
}
