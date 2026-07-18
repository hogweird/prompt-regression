import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { TestResult } from "../runner.js";
import { VERSION } from "../version.js";

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  /** subset of failed: the provider blew up, no output to check */
  errors: number;
  /** summed over results that reported usage; cached ones included */
  tokens: { prompt: number; completion: number };
}

export interface RunReport {
  schemaVersion: 1;
  tool: string;
  startedAt: string;
  durationMs: number;
  summary: RunSummary;
  results: TestResult[];
}

export function summarize(results: TestResult[]): RunSummary {
  const passed = results.filter((r) => r.passed).length;
  const tokens = { prompt: 0, completion: 0 };
  for (const r of results) {
    tokens.prompt += r.usage?.promptTokens ?? 0;
    tokens.completion += r.usage?.completionTokens ?? 0;
  }
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    errors: results.filter((r) => r.error !== undefined).length,
    tokens,
  };
}

export function buildReport(results: TestResult[], startedAt: Date): RunReport {
  return {
    schemaVersion: 1,
    tool: `prompt-regression@${VERSION}`,
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    summary: summarize(results),
    results,
  };
}

export async function writeReport(file: string, report: RunReport): Promise<void> {
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(file, JSON.stringify(report, null, 2) + "\n");
}

export async function readReport(file: string): Promise<RunReport> {
  const data = JSON.parse(await readFile(file, "utf8")) as Partial<RunReport>;
  if (data.schemaVersion !== 1 || !Array.isArray(data.results)) {
    throw new Error(`${file}: not a prompt-regression results file`);
  }
  return data as RunReport;
}
