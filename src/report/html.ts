import type { TestResult } from "../types.js";
import type { Change, ChangeKind, Comparison } from "./compare.js";
import { isRegression } from "./compare.js";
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
:root {
  --bg: #fafafa; --fg: #1d1f23; --muted: #6b6f76; --card: #fff; --line: #e4e4e7; --code: #f4f4f5;
  --pass: #1b7f3b; --pass-bg: #d8f3dc; --fail: #c62828; --fail-bg: #ffd9d9; --warn: #9a6700; --warn-bg: #fff1c2;
  --del: #ffd0d0; --ins: #c8f0cf;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #131417; --fg: #e6e6e6; --muted: #9a9ea6; --card: #1c1d21; --line: #2c2e33; --code: #24262b;
    --pass: #5fd38a; --pass-bg: #173d24; --fail: #ff7b7b; --fail-bg: #4a1d1d; --warn: #f0c35b; --warn-bg: #3f3214;
    --del: #5c2525; --ins: #1f4a2a;
  }
}
* { box-sizing: border-box; }
body { font: 14px/1.45 system-ui, sans-serif; margin: 0; color: var(--fg); background: var(--bg); }
header, main, footer { max-width: 1200px; margin: 0 auto; padding: 16px 24px; }
h1 { margin: 0 0 4px; font-size: 22px; }
h2 { font-size: 17px; margin: 28px 0 8px; }
h2 small, .meta, footer { color: var(--muted); font-weight: normal; }
.chip { display: inline-block; padding: 2px 10px; border-radius: 12px; margin: 0 6px 6px 0; background: var(--code); }
.chip.pass { background: var(--pass-bg); } .chip.fail { background: var(--fail-bg); } .chip.warn { background: var(--warn-bg); }
.filters button { font: inherit; border: 1px solid var(--line); background: var(--card); color: var(--fg);
  border-radius: 6px; padding: 3px 10px; margin-right: 4px; cursor: pointer; }
.filters button.on { border-color: var(--fg); }
table.grid { border-collapse: collapse; background: var(--card); }
.grid th, .grid td { padding: 4px 10px; border: 1px solid var(--line); text-align: center; }
.grid th:first-child, .grid td:first-child { text-align: left; }
.grid th { font-weight: 500; color: var(--muted); }
.grid tfoot td { color: var(--muted); font-size: 13px; } .grid td.rate.low { color: var(--fail); }
.cell { display: inline-block; min-width: 2.2em; border-radius: 4px; text-decoration: none; font-weight: 600; }
.cell.pass { color: var(--pass); background: var(--pass-bg); } .cell.fail { color: var(--fail); background: var(--fail-bg); }
.cell.regressed { outline: 2px solid var(--fail); } .cell.changed { outline: 2px dashed var(--warn); }
.tag { font-size: 12px; border-radius: 4px; padding: 0 6px; margin-left: 6px; background: var(--code); color: var(--muted); }
.tag.regressed { background: var(--fail-bg); color: var(--fail); } .tag.fixed { background: var(--pass-bg); color: var(--pass); }
.tag.changed { background: var(--warn-bg); color: var(--warn); }
details { background: var(--card); border: 1px solid var(--line); border-radius: 6px; margin: 8px 0; padding: 8px 12px; }
details[data-status=fail] { border-left: 4px solid var(--fail); } details[data-status=pass] { border-left: 4px solid var(--pass); }
summary { cursor: pointer; }
summary small { color: var(--muted); }
pre { white-space: pre-wrap; word-break: break-word; background: var(--code); padding: 8px; border-radius: 4px; margin: 4px 0; }
.outputs { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 800px) { .outputs { grid-template-columns: 1fr; } }
.assertions { padding-left: 1.2em; } .assertions li.fail { color: var(--fail); }
.assertions li.pass::marker { content: "✓ "; color: var(--pass); } .assertions li.fail::marker { content: "✗ "; }
.diff span { display: block; } .diff .del { background: var(--del); } .diff .ins { background: var(--ins); }
.diff .del::before { content: "- "; } .diff .ins::before { content: "+ "; } .diff .eq::before { content: "  "; }
.words del { background: var(--del); } .words ins { background: var(--ins); text-decoration: none; }
details.prompt { border: none; padding: 0; margin: 4px 0; background: none; }
details.prompt summary { color: var(--muted); }
.role { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
.same, .error { color: var(--muted); font-style: italic; } .error { color: var(--fail); }
body[data-filter=failing] details[data-status=pass],
body[data-filter=regressions] details:not([data-regression]),
body[data-filter=changed] details:not([data-change=changed]):not([data-change=regressed]):not([data-change=fixed]) { display: none; }
`;

// filter buttons + open the details a grid cell points at
const JS = `
for (const b of document.querySelectorAll("[data-show]")) {
  b.addEventListener("click", () => {
    document.body.dataset.filter = b.dataset.show;
    for (const x of document.querySelectorAll("[data-show]")) x.classList.toggle("on", x === b);
  });
}
const openTarget = () => {
  const el = location.hash && document.getElementById(location.hash.slice(1));
  if (el && el.tagName === "DETAILS") el.open = true;
};
addEventListener("hashchange", openTarget);
openTarget();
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
  if (baseline.output === r.output) {
    return `<div><h4>baseline</h4><p class="same">same output as baseline</p></div>`;
  }
  return `<div><h4>diff vs baseline</h4>${renderDiff(baseline.output, r.output)}</div>`;
}

function changeTag(kind: ChangeKind | undefined): string {
  if (!kind || kind === "unchanged") return "";
  return `<span class="tag ${kind}">${kind}</span>`;
}

function promptBlock(r: TestResult): string {
  if (!r.messages?.length) return "";
  const msgs = r.messages
    .map((m) => `<div class="role">${escapeHtml(m.role)}</div><pre>${escapeHtml(m.content)}</pre>`)
    .join("");
  return `<details class="prompt"><summary>prompt</summary>${msgs}</details>`;
}

function resultDetails(r: TestResult, i: number, change: Change | undefined): string {
  const assertions = r.assertions
    .map(
      (a) =>
        `<li class="${a.pass ? "pass" : "fail"}"><b>${escapeHtml(a.type)}</b> ${escapeHtml(a.message)}</li>`,
    )
    .join("");
  const attrs = [
    `id="${anchor(r, i)}"`,
    `data-status="${r.passed ? "pass" : "fail"}"`,
    change ? `data-change="${change.kind}"` : "",
    change && isRegression(change) ? "data-regression" : "",
    r.passed ? "" : "open",
  ]
    .filter(Boolean)
    .join(" ");
  const tok = r.usage ? `, ${r.usage.promptTokens}+${r.usage.completionTokens} tok` : "";
  const meta = `${r.latencyMs} ms${tok}${r.cached ? ", cached" : ""}`;
  return `<details ${attrs}>
<summary>${escapeHtml(r.case)} <small>[${escapeHtml(r.model)} t=${r.temperature}] ${meta}</small>${changeTag(change?.kind)}</summary>
${r.error ? `<p class="error">error: ${escapeHtml(r.error)}</p>` : ""}
${assertions ? `<ul class="assertions">${assertions}</ul>` : ""}
${promptBlock(r)}
<div class="outputs">
  <div><h4>output</h4><pre>${escapeHtml(r.output)}</pre></div>
  ${baselineBlock(r, change?.baseline)}
</div>
</details>`;
}

/** cases down, model × temperature across */
function grid(rows: { r: TestResult; i: number }[], changes: Map<string, Change>): string {
  const cols: string[] = [];
  const colOf = (r: TestResult) => `${r.model} t=${r.temperature}`;
  const cases: string[] = [];
  const cells = new Map<string, { r: TestResult; i: number }>();
  for (const row of rows) {
    const col = colOf(row.r);
    if (!cols.includes(col)) cols.push(col);
    if (!cases.includes(row.r.case)) cases.push(row.r.case);
    cells.set(`${row.r.case}\u0000${col}`, row);
  }
  const head = `<tr><th>case</th>${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr>`;
  const body = cases.map((name) => {
    const tds = cols.map((col) => {
      const cell = cells.get(`${name}\u0000${col}`);
      if (!cell) return "<td></td>";
      const { r, i } = cell;
      const kind = changes.get(r.key)?.kind;
      const cls = [
        "cell",
        r.passed ? "pass" : "fail",
        kind === "regressed" || kind === "changed" ? kind : "",
      ];
      const why = r.error ?? r.assertions.find((a) => !a.pass)?.message;
      const title = [
        r.passed ? "pass" : "fail",
        kind && kind !== "unchanged" ? ` (${kind})` : "",
        why ? `: ${why.length > 140 ? why.slice(0, 137) + "..." : why}` : "",
      ].join("");
      return `<td><a class="${cls.join(" ").trim()}" href="#${anchor(r, i)}" title="${escapeHtml(title)}">${r.passed ? "✓" : "✗"}</a></td>`;
    });
    return `<tr><td>${escapeHtml(name)}</td>${tds.join("")}</tr>`;
  });
  // the point of a matrix: which model/temperature holds up
  const rates = cols.map((col) => {
    const inCol = rows.filter((row) => colOf(row.r) === col);
    const pct = Math.round((inCol.filter((row) => row.r.passed).length / inCol.length) * 100);
    return `<td class="rate${pct < 100 ? " low" : ""}">${pct}%</td>`;
  });
  const foot = cases.length > 1 ? `<tfoot><tr><td>pass rate</td>${rates.join("")}</tr></tfoot>` : "";
  return `<table class="grid"><thead>${head}</thead><tbody>${body.join("\n")}</tbody>${foot}</table>`;
}

function chips(report: RunReport, cmp: Comparison | undefined): string {
  const s = report.summary;
  const out = [
    `<span class="chip pass">${s.passed} passed</span>`,
    s.failed ? `<span class="chip fail">${s.failed} failed</span>` : "",
    s.errors ? `<span class="chip fail">${s.errors} errored</span>` : "",
    `<span class="chip">${s.total} total</span>`,
  ];
  if (cmp) {
    const c = cmp.counts;
    out.push(
      cmp.regressions.length ? `<span class="chip fail">${cmp.regressions.length} regressions</span>` : "",
      c.fixed ? `<span class="chip pass">${c.fixed} fixed</span>` : "",
      c.changed ? `<span class="chip warn">${c.changed} changed</span>` : "",
      c.removed ? `<span class="chip">${c.removed} removed</span>` : "",
    );
  }
  return out.filter(Boolean).join("\n");
}

export function renderHtml(report: RunReport, opts: HtmlOptions = {}): string {
  const title = opts.title ?? "prompt-regression report";
  const cmp = opts.comparison;
  const changes = new Map(cmp?.changes.map((c) => [c.key, c]));

  const bySuite = new Map<string, { r: TestResult; i: number }[]>();
  report.results.forEach((r, i) => {
    const list = bySuite.get(r.suite) ?? [];
    list.push({ r, i });
    bySuite.set(r.suite, list);
  });

  const sections = [...bySuite].map(([suite, rows]) => {
    const details = rows.map(({ r, i }) => resultDetails(r, i, changes.get(r.key))).join("\n");
    return `<section>
<h2>${escapeHtml(suite)} <small>${escapeHtml(rows[0]!.r.file)}</small></h2>
${grid(rows, changes)}
${details}
</section>`;
  });

  const removed = cmp?.changes.filter((c) => c.kind === "removed") ?? [];
  if (removed.length) {
    const items = removed.map((c) => `<li>${escapeHtml(c.baseline?.id ?? c.key)}</li>`).join("");
    sections.push(`<section><h2>removed since baseline</h2><ul>${items}</ul></section>`);
  }

  const filters = cmp ? ["all", "failing", "regressions", "changed"] : ["all", "failing"];

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${CSS}</style>
</head>
<body data-filter="all">
<header>
<h1>${escapeHtml(title)}</h1>
<p class="meta">${escapeHtml(report.startedAt)} · ${(report.durationMs / 1000).toFixed(1)}s · ${escapeHtml(report.tool)}</p>
${chips(report, cmp)}
<div class="filters">${filters.map((f, i) => `<button data-show="${f}"${i === 0 ? ' class="on"' : ""}>${f}</button>`).join("")}</div>
</header>
<main>
${sections.join("\n")}
</main>
<footer>${escapeHtml(report.tool)}</footer>
<script>${JS}</script>
</body>
</html>
`;
}
