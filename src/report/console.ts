import pc from "picocolors";
import type { TestResult } from "../runner.js";
import type { Comparison } from "./compare.js";
import type { RunSummary } from "./results.js";

const out = (line = "") => process.stdout.write(line + "\n");

function label(r: TestResult): string {
  return `${r.case} ${pc.dim(`[${r.model} t=${r.temperature}]`)}`;
}

export function printResults(results: TestResult[]): void {
  let suite: string | undefined;
  for (const r of results) {
    if (r.suite !== suite) {
      suite = r.suite;
      out(`\n${pc.bold(suite)} ${pc.dim(r.file)}`);
    }
    const mark = r.passed ? pc.green("✓") : pc.red("✗");
    out(`  ${mark} ${label(r)}${r.cached ? pc.dim(" (cached)") : ""}`);
    if (r.error) out(`      ${pc.red("error")} ${r.error}`);
    for (const a of r.assertions) {
      if (!a.pass) out(`      ${pc.yellow(a.type)} ${a.message}`);
    }
  }
}

function compact(n: number): string {
  return n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export function printSummary(s: RunSummary, durationMs: number): void {
  const parts = [pc.green(`${s.passed} passed`)];
  if (s.failed) parts.push(pc.red(`${s.failed} failed`));
  if (s.errors) parts.push(pc.red(`${s.errors} errored`));
  const extra = [`${s.total} total`, `${(durationMs / 1000).toFixed(1)}s`];
  // older results files have no token counts
  const tokens = (s.tokens?.prompt ?? 0) + (s.tokens?.completion ?? 0);
  if (tokens) extra.push(`${compact(tokens)} tokens`);
  out(`\n${parts.join(", ")} ${pc.dim(`(${extra.join(", ")})`)}`);
}

export function printComparison(cmp: Comparison): void {
  const { counts } = cmp;
  const parts: string[] = [];
  if (counts.regressed) parts.push(pc.red(`${counts.regressed} regressed`));
  if (counts.fixed) parts.push(pc.green(`${counts.fixed} fixed`));
  if (counts.changed) parts.push(pc.yellow(`${counts.changed} changed`));
  if (counts["still-failing"]) parts.push(`${counts["still-failing"]} still failing`);
  if (counts.new) parts.push(`${counts.new} new`);
  if (counts.removed) parts.push(`${counts.removed} removed`);
  out(`vs baseline: ${parts.length ? parts.join(", ") : pc.dim("no changes")}`);
  for (const c of cmp.regressions) {
    const why = c.kind === "new" ? "new and failing" : "was passing";
    out(
      `  ${pc.red("regression")} ${c.current ? `${c.current.suite} › ${label(c.current)}` : c.key} ${pc.dim(why)}`,
    );
  }
}
