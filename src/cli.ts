#!/usr/bin/env node
import { loadSuite, SuiteError } from "./suite/load.js";

const USAGE = `usage: prompt-regression run <suite.yaml...>`;

async function run(files: string[]): Promise<number> {
  if (files.length === 0) {
    console.error(USAGE);
    return 2;
  }
  for (const file of files) {
    const suite = await loadSuite(file);
    console.log(`${suite.name}: ${suite.cases.length} case(s)`);
    for (const c of suite.cases) console.log(`  - ${c.name}`);
  }
  return 0;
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
    if (err instanceof SuiteError) console.error(err.message);
    else console.error(err);
    process.exitCode = 2;
  },
);
