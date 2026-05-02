#!/usr/bin/env node
import { parseArgs } from "node:util";
import { ProviderError } from "./providers/index.js";
import { compare } from "./report/compare.js";
import { buildReport, readReport, writeReport } from "./report/results.js";
import { runSuites } from "./runner.js";
import { loadSuite, SuiteError } from "./suite/load.js";
import { TemplateError } from "./suite/template.js";
import { VERSION } from "./version.js";

const USAGE = `usage: prompt-regression run [options] <suite.yaml...>

options:
  --provider <id>            use this provider for every suite (mock, openai)
  -m, --models <a,b>         run against these models instead of the suite's
  -t, --temperatures <0,0.7> same for temperatures
  --judge-model <name>       model for judge assertions when the suite doesn't set one
  --no-cache                 always call the provider, don't read or write the cache
  --cache-dir <dir>          where cached responses live (default .prompt-regression/cache)
  -j, --concurrency <n>      requests in flight (default 4)
  -o, --out <file.json>      write results as JSON
  -b, --baseline <file.json> compare against an earlier --out; exit 1 only on regressions
  -v, --version              print the version
  -h, --help        show this help`;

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

  let failed = 0;
  for (const r of results) {
    console.log(`${r.passed ? "PASS" : "FAIL"} ${r.id}${r.cached ? " (cached)" : ""}`);
    if (r.error) console.log(`     error: ${r.error}`);
    for (const c of r.checks) if (!c.pass) console.log(`     ${c.type}: ${c.message}`);
    if (!r.passed) failed++;
  }
  console.log(`\n${results.length - failed}/${results.length} passed`);
  if (values.out) {
    await writeReport(values.out, buildReport(results, startedAt));
    console.log(`results written to ${values.out}`);
  }

  if (!baseline) return failed > 0 ? 1 : 0;

  const cmp = compare(results, baseline.results);
  const parts = Object.entries(cmp.counts)
    .filter(([kind, n]) => n > 0 && kind !== "unchanged")
    .map(([kind, n]) => `${n} ${kind}`);
  console.log(`vs baseline: ${parts.length ? parts.join(", ") : "no changes"}`);
  for (const c of cmp.regressions) console.log(`  REGRESSION ${c.current?.id ?? c.key}`);
  return cmp.regressions.length > 0 ? 1 : 0;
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
