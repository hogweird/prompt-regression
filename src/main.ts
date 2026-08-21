import { existsSync } from "node:fs";
import { appendFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import pc from "picocolors";
import { DEFAULT_CACHE_DIR, ResponseCache } from "./cache/cache.js";
import { ConfigError, loadConfig } from "./config.js";
import { init } from "./init.js";
import { ProviderError, providerTypes } from "./providers/index.js";
import { compare } from "./report/compare.js";
import { printComparison, printResults, printSummary } from "./report/console.js";
import { renderHtml } from "./report/html.js";
import { renderMarkdown } from "./report/markdown.js";
import { buildReport, readReport, ResultsFileError, summarize, writeReport } from "./report/results.js";
import { runSuites, type TestResult } from "./runner.js";
import { expand } from "./suite/expand.js";
import { findSuites } from "./suite/find.js";
import { loadSuite, SuiteError } from "./suite/load.js";
import { TemplateError } from "./suite/template.js";
import { VERSION } from "./version.js";

const USAGE = `usage:
  prompt-regression run [options] [suite.yaml|dir...]
  prompt-regression validate [-c <config>] [suite.yaml|dir...]
  prompt-regression report <results.json> [-b <file.json>] [--html <file>] [--markdown <file>]
  prompt-regression cache <stats|clear> [--cache-dir <dir>] [-c <config>]
  prompt-regression init
  prompt-regression --version | --help

run:
  -c, --config <file>        project config (default: ./prompt-regression.yaml if present)
  --dotenv <file>            load env vars (OPENAI_BASE_URL, keys, ...) from a dotenv file first
  --provider <id>            use this provider for every suite (mock, openai, or a config name)
  -m, --models <a,b>         run against these models instead of the suite's
  -t, --temperatures <0,0.7> same for temperatures
  --judge-model <name>       model for judge assertions when nothing else sets one
  -f, --filter <text|/re/>   only run tests whose id matches
  -j, --concurrency <n>      requests in flight (default 4)
  --no-cache                 always call the provider, don't read or write the cache
  --cache-dir <dir>          default .prompt-regression/cache

output:
  -o, --out <file.json>      results as JSON
  --html <file.html>         HTML report
  --markdown <file.md>       short summary, appended (made for $GITHUB_STEP_SUMMARY)

baseline:
  -b, --baseline <file.json> compare against an earlier --out
  -u, --update-baseline      then overwrite it with this run (creates it if missing)
  --fail-on <what>           failures | regressions | never
                             (default: regressions with --baseline, failures without)

init writes prompt-regression.yaml and prompts/example.yaml, never overwriting.`;

/** "[12/40] 2 failed" on one line of stderr, only when someone is watching */
function progress(): ((r: TestResult, done: number, total: number) => void) | undefined {
  if (!process.stderr.isTTY) return undefined;
  let failed = 0;
  return (r, done, total) => {
    if (!r.passed) failed++;
    const line = `[${done}/${total}]${failed ? ` ${failed} failed` : ""}`;
    process.stderr.write(done === total ? "\r\x1b[K" : `\r${line}`);
  };
}

async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      // not --env-file: node scans argv for that one itself, even after the script name,
      // and exits 9 when the file is missing before we ever get to run
      dotenv: { type: "string" },
      provider: { type: "string" },
      models: { type: "string", short: "m" },
      temperatures: { type: "string", short: "t" },
      "judge-model": { type: "string" },
      filter: { type: "string", short: "f" },
      "no-cache": { type: "boolean" },
      "cache-dir": { type: "string" },
      concurrency: { type: "string", short: "j" },
      out: { type: "string", short: "o" },
      baseline: { type: "string", short: "b" },
      "update-baseline": { type: "boolean", short: "u" },
      "fail-on": { type: "string" },
      html: { type: "string" },
      markdown: { type: "string" },
    },
  });
  const failOn = values["fail-on"] ?? (values.baseline ? "regressions" : "failures");
  if (!["failures", "regressions", "never"].includes(failOn)) {
    console.error(`bad --fail-on: ${failOn} (failures, regressions or never)`);
    return 2;
  }
  if (failOn === "regressions" && !values.baseline) {
    console.error("--fail-on regressions needs --baseline");
    return 2;
  }
  const update = values["update-baseline"] === true;
  if (update && !values.baseline) {
    console.error("--update-baseline needs --baseline <file>");
    return 2;
  }
  const models = values.models
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const temperatures = values.temperatures?.split(",").map(Number);
  if (temperatures?.some((t) => Number.isNaN(t))) {
    console.error(`bad --temperatures: ${values.temperatures}`);
    return 2;
  }
  // explicit only; picking up a stray .env from cwd is how keys end up in the wrong place
  if (values.dotenv) {
    if (!existsSync(values.dotenv)) {
      console.error(`dotenv file not found: ${values.dotenv}`);
      return 2;
    }
    process.loadEnvFile(values.dotenv);
  }
  const config = await loadConfig(values.config);
  const paths = positionals.length ? positionals : config.suites;
  if (paths.length === 0) {
    console.error(USAGE);
    return 2;
  }
  const concurrency = values.concurrency === undefined ? undefined : Number(values.concurrency);
  if (concurrency !== undefined && !(Number.isInteger(concurrency) && concurrency > 0)) {
    console.error(`bad --concurrency: ${values.concurrency}`);
    return 2;
  }

  // with -u a missing baseline is fine, that's how the first one gets made
  const baseline =
    values.baseline && !(update && !existsSync(values.baseline))
      ? await readReport(values.baseline)
      : undefined;
  const suites = [];
  for (const file of await findSuites(paths)) suites.push(await loadSuite(file));
  const startedAt = new Date();
  const results = await runSuites(suites, {
    provider: values.provider,
    models,
    temperatures,
    cacheDir: values["no-cache"] ? null : (values["cache-dir"] ?? config.cacheDir),
    concurrency: concurrency ?? config.concurrency,
    judgeModel: values["judge-model"] ?? config.judge.model,
    judgeProvider: config.judge.provider,
    providers: config.providers,
    filter: values.filter,
    onResult: progress(),
    onPlan: (plan) => {
      if (plan.only) console.error(pc.yellow(`only: running ${plan.selected} test(s) marked \`only\``));
      if (plan.skipped) console.error(pc.dim(`${plan.skipped} skipped`));
    },
  });
  if (results.length === 0) {
    console.error(values.filter ? `nothing matches --filter ${values.filter}` : "no tests found");
    return 2;
  }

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
  if (values.markdown) await appendFile(values.markdown, renderMarkdown(report, cmp));

  if (cmp) printComparison(cmp);
  if (update && values.baseline) {
    await writeReport(values.baseline, report);
    console.log(`baseline ${baseline ? "updated" : "created"}: ${values.baseline}`);
    // accepting the new state is the point, so it isn't a failure
    return 0;
  }
  if (failOn === "never") return 0;
  if (failOn === "regressions") return (cmp?.regressions.length ?? 0) > 0 ? 1 : 0;
  return summary.failed > 0 ? 1 : 0;
}

async function report(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      baseline: { type: "string", short: "b" },
      html: { type: "string" },
      markdown: { type: "string" },
    },
  });
  if (positionals.length !== 1 || !(values.html || values.markdown)) {
    console.error(USAGE);
    return 2;
  }
  const current = await readReport(positionals[0]!);
  const baseline = values.baseline ? await readReport(values.baseline) : undefined;
  const cmp = baseline ? compare(current.results, baseline.results) : undefined;
  printSummary(current.summary, current.durationMs);
  if (cmp) printComparison(cmp);
  if (values.html) {
    await writeFile(values.html, renderHtml(current, { comparison: cmp }));
    console.log(`report written to ${values.html}`);
  }
  if (values.markdown) await appendFile(values.markdown, renderMarkdown(current, cmp));
  return 0;
}

/** load + render everything without calling a provider */
async function validate(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { config: { type: "string", short: "c" } },
  });
  const config = await loadConfig(values.config);
  const paths = positionals.length ? positionals : config.suites;
  if (paths.length === 0) {
    console.error(USAGE);
    return 2;
  }
  // names only: building an openai provider would want OPENAI_BASE_URL, and
  // validate should work without any endpoint configured
  const knownProviders = new Set([...providerTypes, ...Object.keys(config.providers)]);
  let bad = 0;
  for (const file of await findSuites(paths)) {
    try {
      const suite = await loadSuite(file);
      for (const id of [suite.provider.id, suite.judge.provider?.id]) {
        if (id !== undefined && !knownProviders.has(id)) {
          throw new SuiteError(file, `unknown provider "${id}" (known: ${[...knownProviders].join(", ")})`);
        }
      }
      const runs = expand(suite).length;
      console.log(`ok   ${file} (${suite.cases.length} cases, ${runs} runs)`);
    } catch (err) {
      if (!(err instanceof SuiteError || err instanceof TemplateError)) throw err;
      // TemplateError has no file in it
      console.log(`FAIL ${err instanceof SuiteError ? err.message : `${file}: ${err.message}`}`);
      bad++;
    }
  }
  return bad > 0 ? 1 : 0;
}

async function cache(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { config: { type: "string", short: "c" }, "cache-dir": { type: "string" } },
  });
  const config = await loadConfig(values.config);
  const dir = values["cache-dir"] ?? config.cacheDir ?? DEFAULT_CACHE_DIR;
  const c = new ResponseCache(dir);
  if (positionals[0] === "stats") {
    const s = await c.stats();
    console.log(`${dir}: ${s.entries} entries, ${(s.bytes / 1024).toFixed(1)} KiB`);
    return 0;
  }
  if (positionals[0] === "clear") {
    console.log(`${dir}: removed ${await c.clear()} entries`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

async function dispatch(argv: string[]): Promise<number> {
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
  if (cmd === "validate") return validate(rest);
  if (cmd === "cache") return cache(rest);
  if (cmd === "init") {
    for (const r of await init(process.cwd())) console.log(`${r.created ? "created" : "exists "} ${r.file}`);
    console.log("next: prompt-regression run");
    return 0;
  }
  console.error(`unknown command: ${cmd}`);
  console.error(USAGE);
  return 2;
}

const KNOWN_ERRORS = [SuiteError, TemplateError, ProviderError, ConfigError, ResultsFileError];

/** Runs a command and returns the exit code. User errors are printed, bugs are thrown. */
export async function main(argv: string[]): Promise<number> {
  try {
    return await dispatch(argv);
  } catch (err) {
    // parseArgs throws TypeErrors with a code for bad flags; fs errors are user errors too
    const code = (err as { code?: string }).code ?? "";
    const expected = code.startsWith("ERR_PARSE_ARGS") || ["ENOENT", "EACCES", "EISDIR"].includes(code);
    if (!expected && !KNOWN_ERRORS.some((E) => err instanceof E)) throw err;
    console.error((err as Error).message);
    return 2;
  }
}
