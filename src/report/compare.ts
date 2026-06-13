import type { TestResult } from "../runner.js";

export type ChangeKind =
  | "regressed"
  | "fixed"
  | "changed"
  | "unchanged"
  | "still-failing"
  | "new"
  | "removed";

export interface Change {
  key: string;
  kind: ChangeKind;
  current?: TestResult;
  baseline?: TestResult;
}

export interface Comparison {
  /** current order, removed ones at the end */
  changes: Change[];
  counts: Record<ChangeKind, number>;
  regressions: Change[];
}

/**
 * A new case that fails counts as a regression too. Otherwise the easy way
 * to get a red check green is to rename the case.
 */
export function isRegression(c: Change): boolean {
  return c.kind === "regressed" || (c.kind === "new" && c.current?.passed === false);
}

function kindOf(cur: TestResult, prev: TestResult | undefined): ChangeKind {
  if (!prev) return "new";
  if (prev.passed && !cur.passed) return "regressed";
  if (!prev.passed && cur.passed) return "fixed";
  if (!prev.passed) return "still-failing";
  return prev.output === cur.output ? "unchanged" : "changed";
}

export function compare(current: TestResult[], baseline: TestResult[]): Comparison {
  const base = new Map(baseline.map((r) => [r.key, r]));
  const seen = new Set<string>();
  const changes: Change[] = [];

  for (const cur of current) {
    seen.add(cur.key);
    const prev = base.get(cur.key);
    changes.push({ key: cur.key, kind: kindOf(cur, prev), current: cur, baseline: prev });
  }
  for (const prev of baseline) {
    if (!seen.has(prev.key)) changes.push({ key: prev.key, kind: "removed", baseline: prev });
  }

  const counts: Record<ChangeKind, number> = {
    regressed: 0,
    fixed: 0,
    changed: 0,
    unchanged: 0,
    "still-failing": 0,
    new: 0,
    removed: 0,
  };
  for (const c of changes) counts[c.kind]++;
  return { changes, counts, regressions: changes.filter(isRegression) };
}
