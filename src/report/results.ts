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
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    errors: results.filter((r) => r.error !== undefined).length,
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
