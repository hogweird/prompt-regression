#!/usr/bin/env node
import { loadSuite, SuiteError } from "./suite/load.js";
import { runSuite } from "./runner.js";
import { TemplateError } from "./suite/template.js";

const USAGE = `usage: prompt-regression run <suite.yaml...>`;

async function run(files: string[]): Promise<number> {
  if (files.length === 0) {
    console.error(USAGE);
    return 2;
  }
  let failed = 0;
  for (const file of files) {
    const suite = await loadSuite(file);
    for (const r of await runSuite(suite)) {
      console.log(`${r.passed ? "PASS" : "FAIL"} ${r.suite} / ${r.case}`);
      for (const c of r.checks) if (!c.pass) console.log(`     ${c.type}: ${c.message}`);
      if (!r.passed) failed++;
    }
  }
  return failed > 0 ? 1 : 0;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "-h" || cmd === "--help") {
    console.log(USAGE);
    return 0;
  }
  if (cmd === "run") return run(rest);
  console.error(`unknown command: ${cmd}`);
  console.error(USAGE);
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (err) => {
    if (err instanceof SuiteError || err instanceof TemplateError) console.error(err.message);
    else console.error(err);
    process.exitCode = 2;
  },
);
