import type { TestResult } from "../runner.js";
import type { Change, Comparison } from "./compare.js";
import { diffLines, diffWords } from "./diff.js";
import type { RunReport } from "./results.js";

export interface HtmlOptions {
  title?: string;
  comparison?: Comparison;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const CSS = `
body { font: 14px/1.45 system-ui, sans-serif; margin: 0; color: #1d1f23; background: #fafafa; }
header, main, footer { max-width: 1100px; margin: 0 auto; padding: 16px 24px; }
h1 { margin: 0 0 4px; font-size: 22px; }
.meta { color: #666; margin: 0 0 12px; }
.chip { display: inline-block; padding: 2px 10px; border-radius: 12px; margin-right: 6px; background: #e8e8e8; }
.chip.pass { background: #d8f3dc; } .chip.fail { background: #ffd6d6; }
table { border-collapse: collapse; width: 100%; background: #fff; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #eee; }
td.pass { color: #1b7f3b; } td.fail { color: #c62828; font-weight: 600; }
details { background: #fff; border: 1px solid #e3e3e3; border-radius: 6px; margin: 8px 0; padding: 8px 12px; }
details.fail { border-left: 4px solid #c62828; } details.pass { border-left: 4px solid #2e9d4f; }
summary { cursor: pointer; }
pre { white-space: pre-wrap; word-break: break-word; background: #f4f4f4; padding: 8px; border-radius: 4px; margin: 4px 0; }
.outputs { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.diff span { display: block; } .diff .del { background: #ffe5e5; } .diff .ins { background: #e3f7e6; }
.diff .del::before { content: "- "; } .diff .ins::before { content: "+ "; } .diff .eq::before { content: "  "; }
.words del { background: #ffd0d0; text-decoration: line-through; } .words ins { background: #c8f0cf; text-decoration: none; }
.same { color: #888; font-style: italic; }
.checks li.pass::marker { content: "✓ "; color: #2e9d4f; } .checks li.fail::marker { content: "✗ "; color: #c62828; }
footer { color: #888; font-size: 12px; }
`;

function anchor(r: TestResult, i: number): string {
  return `r${i}-${r.key.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}`;
}

const WORD_DIFF_MAX = 3000; // characters; beyond that line diffs read better

function renderDiff(before: string, after: string): string {
  if (before.length + after.length <= WORD_DIFF_MAX) {
    const words = diffWords(before, after)
      .map((d) => (d.op === "eq" ? escapeHtml(d.text) : `<${d.op}>${escapeHtml(d.text)}</${d.op}>`))
      .join("");
    return `<pre class="words">${words}</pre>`;
  }
  const lines = diffLines(before, after)
    .map((d) => `<span class="${d.op}">${escapeHtml(d.text)}</span>`)
    .join("");
  return `<pre class="diff">${lines}</pre>`;
}

function baselineBlock(r: TestResult, baseline: TestResult | undefined): string {
  if (!baseline) return "";
  if (baseline.output === r.output)
    return `<div><h4>baseline</h4><p class="same">same output as baseline</p></div>`;
  return `<div><h4>diff vs baseline</h4>${renderDiff(baseline.output, r.output)}</div>`;
}

function resultDetails(r: TestResult, i: number, change: Change | undefined): string {
  const checks = r.assertions
    .map(
      (a) =>
        `<li class="${a.pass ? "pass" : "fail"}"><b>${escapeHtml(a.type)}</b> ${escapeHtml(a.message)}</li>`,
    )
    .join("");
  const baseline = change?.baseline;
  return `<details id="${anchor(r, i)}" class="${r.passed ? "pass" : "fail"}"${r.passed ? "" : " open"}>
<summary>${escapeHtml(r.case)} <small>[${escapeHtml(r.model)} t=${r.temperature}]</small></summary>
${r.error ? `<p class="error">error: ${escapeHtml(r.error)}</p>` : ""}
${checks ? `<ul class="checks">${checks}</ul>` : ""}
<div class="outputs">
  <div><h4>output</h4><pre>${escapeHtml(r.output)}</pre></div>
  ${baselineBlock(r, baseline)}
</div>
</details>`;
}

export function renderHtml(report: RunReport, opts: HtmlOptions = {}): string {
  const title = opts.title ?? "prompt-regression report";
  const changes = new Map(opts.comparison?.changes.map((c) => [c.key, c]));
  const { summary } = report;

  const bySuite = new Map<string, { r: TestResult; i: number }[]>();
  report.results.forEach((r, i) => {
    const list = bySuite.get(r.suite) ?? [];
    list.push({ r, i });
    bySuite.set(r.suite, list);
  });

  const sections = [...bySuite].map(([suite, rows]) => {
    const tr = rows
      .map(({ r, i }) => {
        const change = changes.get(r.key);
        return `<tr><td><a href="#${anchor(r, i)}">${escapeHtml(r.case)}</a></td><td>${escapeHtml(r.model)}</td>
<td>${r.temperature}</td><td class="${r.passed ? "pass" : "fail"}">${r.passed ? "pass" : "fail"}</td>
<td>${change ? change.kind : ""}</td></tr>`;
      })
      .join("\n");
    const details = rows.map(({ r, i }) => resultDetails(r, i, changes.get(r.key))).join("\n");
    return `<section><h2>${escapeHtml(suite)}</h2>
<table><thead><tr><th>case</th><th>model</th><th>t</th><th>status</th><th>vs baseline</th></tr></thead>
<tbody>${tr}</tbody></table>
${details}
</section>`;
  });

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body>
<header>
<h1>${escapeHtml(title)}</h1>
<p class="meta">${escapeHtml(report.startedAt)} · ${(report.durationMs / 1000).toFixed(1)}s · ${escapeHtml(report.tool)}</p>
<span class="chip pass">${summary.passed} passed</span>
<span class="chip fail">${summary.failed} failed</span>
<span class="chip">${summary.total} total</span>
</header>
<main>
${sections.join("\n")}
</main>
<footer>${escapeHtml(report.tool)}</footer>
</body>
</html>
`;
}
