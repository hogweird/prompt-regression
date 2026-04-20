#!/usr/bin/env node
import { loadSuite, SuiteError } from "./suite/load.js";
import { render, TemplateError } from "./suite/template.js";

const USAGE = `usage: prompt-regression run <suite.yaml...>`;

async function run(files: string[]): Promise<number> {
  if (files.length === 0) {
    console.error(USAGE);
    return 2;
  }
  for (const file of files) {
    const suite = await loadSuite(file);
    console.log(`${suite.name}: ${suite.cases.length} case(s)`);
    for (const c of suite.cases) {
      const vars = { ...suite.vars, ...c.vars };
      console.log(`--- ${c.name}`);
      if (suite.system) console.log(render(suite.system, vars));
      console.log(render(suite.prompt, vars));
    }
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
    if (err instanceof SuiteError || err instanceof TemplateError) console.error(err.message);
    else console.error(err);
    process.exitCode = 2;
  },
);
