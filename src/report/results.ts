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

export class ResultsFileError extends Error {}

export async function readReport(file: string): Promise<RunReport> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new ResultsFileError(`${file} not found (create it with: prompt-regression run --out ${file})`);
    }
    throw err;
  }
  let data: Partial<RunReport>;
  try {
    data = JSON.parse(text) as Partial<RunReport>;
  } catch (err) {
    throw new ResultsFileError(`${file}: not valid JSON (${(err as Error).message})`);
  }
  if (typeof data !== "object" || data === null || !Array.isArray(data.results)) {
    throw new ResultsFileError(`${file}: not a prompt-regression results file`);
  }
  if (data.schemaVersion !== 1) {
    throw new ResultsFileError(`${file}: results schema ${String(data.schemaVersion)}, this version reads 1`);
  }
  for (const [i, r] of data.results.entries()) {
    if (typeof r?.key !== "string" || typeof r.passed !== "boolean" || typeof r.output !== "string") {
      throw new ResultsFileError(`${file}: results[${i}] is missing key/passed/output`);
    }
  }
  return data as RunReport;
}
