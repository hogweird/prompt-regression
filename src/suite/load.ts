import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import type { CaseSpec, ProviderSpec, Suite, Vars } from "./types.js";

export class SuiteError extends Error {
  constructor(
    readonly file: string,
    message: string,
  ) {
    super(`${file}: ${message}`);
  }
}

function isMap(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function providerSpec(file: string, raw: unknown): ProviderSpec {
  if (raw === undefined) return { id: "mock", options: {} };
  if (typeof raw === "string") return { id: raw, options: {} };
  if (isMap(raw) && typeof raw.id === "string") {
    const { id, ...options } = raw;
    return { id, options };
  }
  throw new SuiteError(file, "`provider` must be a name or a mapping with an `id`");
}

export async function loadSuite(file: string): Promise<Suite> {
  const doc = parse(await readFile(file, "utf8"));
  if (!isMap(doc)) throw new SuiteError(file, "expected a mapping at the top level");
  if (typeof doc.prompt !== "string") throw new SuiteError(file, "`prompt` is required");
  if (!Array.isArray(doc.cases) || doc.cases.length === 0) {
    throw new SuiteError(file, "`cases` must be a non-empty list");
  }

  const cases: CaseSpec[] = doc.cases.map((c, i) => {
    if (!isMap(c)) throw new SuiteError(file, `cases[${i}] must be a mapping`);
    return {
      name: typeof c.name === "string" ? c.name : `case ${i + 1}`,
      vars: isMap(c.vars) ? c.vars : {},
      assert: Array.isArray(c.assert) ? c.assert : [],
    };
  });

  return {
    name: typeof doc.name === "string" ? doc.name : path.basename(file, path.extname(file)),
    file,
    description: typeof doc.description === "string" ? doc.description : undefined,
    provider: providerSpec(file, doc.provider),
    model: typeof doc.model === "string" ? doc.model : "echo",
    system: typeof doc.system === "string" ? doc.system : undefined,
    prompt: doc.prompt,
    vars: isMap(doc.vars) ? (doc.vars as Vars) : {},
    cases,
  };
}
