import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildReport, readReport, ResultsFileError, writeReport } from "../src/report/results.js";

async function tmp(name: string, text?: string): Promise<string> {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "pr-results-")), name);
  if (text !== undefined) await writeFile(file, text);
  return file;
}

describe("readReport", () => {
  it("round-trips writeReport", async () => {
    const file = await tmp("nested/dir/r.json");
    const report = buildReport([], new Date("2026-01-01T00:00:00Z"));
    await writeReport(file, report);
    expect(await readReport(file)).toEqual(report);
  });

  it.each([
    ["missing.json", undefined, /not found \(create it with: prompt-regression run --out/],
    ["bad.json", "{ nope", /not valid JSON/],
    ["other.json", '{"hello": 1}', /not a prompt-regression results file/],
    ["future.json", '{"schemaVersion": 2, "results": []}', /results schema 2, this version reads 1/],
    ["broken.json", '{"schemaVersion": 1, "results": [{"key": "k"}]}', /results\[0\] is missing/],
  ])("explains what's wrong with %s", async (name, text, msg) => {
    const file = await tmp(name, text);
    const err = await readReport(file).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ResultsFileError);
    expect((err as Error).message).toMatch(msg);
  });
});
