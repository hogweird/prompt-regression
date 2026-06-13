import { readFileSync } from "node:fs";

// ../package.json resolves to the package root from both src/ and dist/
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  version: string;
};

export const VERSION = pkg.version;
