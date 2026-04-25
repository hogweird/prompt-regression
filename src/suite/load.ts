import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { parseCheck, type CheckSpec } from "../checks.js";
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

const SUITE_KEYS = ["name", "description", "provider", "model", "system", "prompt", "vars", "cases"];
const CASE_KEYS = ["name", "vars", "assert"];

const at = (where: string, msg: string) => (where ? `${where}: ${msg}` : msg);

function checkKeys(file: string, where: string, obj: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      // typos like `asert:` would otherwise silently test nothing
      throw new SuiteError(file, at(where, `unknown key \`${key}\` (expected one of: ${allowed.join(", ")})`));
    }
  }
}

function parseAsserts(file: string, where: string, raw: unknown): CheckSpec[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new SuiteError(file, at(where, "assert must be a list"));
  return raw.map((a, i) => {
    try {
      return parseCheck(a);
    } catch (err) {
      throw new SuiteError(file, at(`${where}.assert[${i}]`, (err as Error).message));
    }
  });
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
  checkKeys(file, "", doc, SUITE_KEYS);
  if (typeof doc.prompt !== "string") throw new SuiteError(file, "`prompt` is required");
  if (!Array.isArray(doc.cases) || doc.cases.length === 0) {
    throw new SuiteError(file, "`cases` must be a non-empty list");
  }

  const cases: CaseSpec[] = doc.cases.map((c, i) => {
    const where = `cases[${i}]`;
    if (!isMap(c)) throw new SuiteError(file, `cases[${i}] must be a mapping`);
    checkKeys(file, where, c, CASE_KEYS);
    if (c.vars !== undefined && !isMap(c.vars)) throw new SuiteError(file, at(where, "vars must be a mapping"));
    return {
      name: typeof c.name === "string" ? c.name : `case ${i + 1}`,
      vars: isMap(c.vars) ? c.vars : {},
      assert: parseAsserts(file, where, c.assert),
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
