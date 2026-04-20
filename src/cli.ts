#!/usr/bin/env node

const USAGE = `usage: prompt-regression run <suite.yaml...>`;

function main(argv: string[]): number {
  const [cmd] = argv;
  if (!cmd || cmd === "-h" || cmd === "--help") {
    console.log(USAGE);
    return 0;
  }
  console.error(`unknown command: ${cmd}`);
  console.error(USAGE);
  return 2;
}

process.exitCode = main(process.argv.slice(2));
