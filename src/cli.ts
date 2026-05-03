#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ProviderError } from "./providers/index.js";
import { compare } from "./report/compare.js";
import { printComparison, printResults, printSummary } from "./report/console.js";
import { renderHtml } from "./report/html.js";
import { buildReport, readReport, summarize, writeReport } from "./report/results.js";
import { runSuites } from "./runner.js";
import { loadSuite, SuiteError } from "./suite/load.js";
import { TemplateError } from "./suite/template.js";
import { VERSION } from "./version.js";

const USAGE = `usage:
  prompt-regression run [options] <suite.yaml...>
  prompt-regression report <results.json> [--baseline <file.json>] --html <file.html>

run options:
  --provider <id>            use this provider for every suite (mock, openai)
  -m, --models <a,b>         run against these models instead of the suite's
  -t, --temperatures <0,0.7> same for temperatures
  --judge-model <name>       model for judge assertions when the suite doesn't set one
  --no-cache                 always call the provider, don't read or write the cache
  --cache-dir <dir>          where cached responses live (default .prompt-regression/cache)
  -j, --concurrency <n>      requests in flight (default 4)
  -o, --out <file.json>      write results as JSON
  -b, --baseline <file.json> compare against an earlier --out; exit 1 only on regressions
  --html <file.html>         write an HTML report
  -v, --version              print the version
  -h, --help                 show this help`;

async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      provider: { type: "string" },
      models: { type: "string", short: "m" },
      temperatures: { type: "string", short: "t" },
      "judge-model": { type: "string" },
      "no-cache": { type: "boolean" },
      "cache-dir": { type: "string" },
      concurrency: { type: "string", short: "j" },
      out: { type: "string", short: "o" },
      baseline: { type: "string", short: "b" },
      html: { type: "string" },
    },
  });
  const models = values.models?.split(",").map((s) => s.trim()).filter(Boolean);
  const temperatures = values.temperatures?.split(",").map(Number);
  if (temperatures?.some((t) => Number.isNaN(t))) {
    console.error(`bad --temperatures: ${values.temperatures}`);
    return 2;
  }
  if (positionals.length === 0) {
    console.error(USAGE);
    return 2;
  }
  const concurrency = values.concurrency === undefined ? undefined : Number(values.concurrency);
  if (concurrency !== undefined && !(Number.isInteger(concurrency) && concurrency > 0)) {
    console.error(`bad --concurrency: ${values.concurrency}`);
    return 2;
  }

  const baseline = values.baseline ? await readReport(values.baseline) : undefined;
  const suites = [];
  for (const file of positionals) suites.push(await loadSuite(file));
  const startedAt = new Date();
  const results = await runSuites(suites, {
    provider: values.provider,
    models,
    temperatures,
    cacheDir: values["no-cache"] ? null : values["cache-dir"],
    concurrency,
    judgeModel: values["judge-model"],
  });

  const summary = summarize(results);
  printResults(results);
  printSummary(summary, Date.now() - startedAt.getTime());
  const report = buildReport(results, startedAt);
  if (values.out) {
    await writeReport(values.out, report);
    console.log(`results written to ${values.out}`);
  }
  const cmp = baseline ? compare(results, baseline.results) : undefined;
  if (values.html) {
    await writeFile(values.html, renderHtml(report, { comparison: cmp }));
    console.log(`report written to ${values.html}`);
  }

  if (!cmp) return summary.failed > 0 ? 1 : 0;
  printComparison(cmp);
  return cmp.regressions.length > 0 ? 1 : 0;
}

async function report(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      baseline: { type: "string", short: "b" },
      html: { type: "string" },
    },
  });
  if (positionals.length !== 1 || !values.html) {
    console.error(USAGE);
    return 2;
  }
  const current = await readReport(positionals[0]!);
  const baseline = values.baseline ? await readReport(values.baseline) : undefined;
  const cmp = baseline ? compare(current.results, baseline.results) : undefined;
  printSummary(current.summary, current.durationMs);
  if (cmp) printComparison(cmp);
  await writeFile(values.html, renderHtml(current, { comparison: cmp }));
  console.log(`report written to ${values.html}`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "-h" || cmd === "--help") {
    console.log(USAGE);
    return 0;
  }
  if (cmd === "-v" || cmd === "--version") {
    console.log(VERSION);
    return 0;
  }
  if (cmd === "run") return run(rest);
  if (cmd === "report") return report(rest);
  console.error(`unknown command: ${cmd}`);
  console.error(USAGE);
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (err: unknown) => {
    const known = [SuiteError, TemplateError, ProviderError].some((E) => err instanceof E);
    // parseArgs throws TypeErrors with a code for bad flags
    const badFlag = (err as { code?: string }).code?.startsWith("ERR_PARSE_ARGS");
    console.error(known || badFlag ? (err as Error).message : err);
    process.exitCode = 2;
  },
);
