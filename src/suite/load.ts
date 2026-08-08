import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { parseAssertion, type AssertionSpec } from "../assertions/index.js";
import type { CaseSpec, JudgeSpec, ProviderSpec, Suite, Vars } from "./types.js";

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

const SUITE_KEYS = [
  "name",
  "description",
  "provider",
  "model",
  "models",
  "temperatures",
  "system",
  "prompt",
  "vars",
  "fixtures",
  "judge",
  "assert",
  "cases",
];
const CASE_KEYS = ["name", "vars", "assert", "each", "skip", "only"];

const at = (where: string, msg: string) => (where ? `${where}: ${msg}` : msg);

function checkKeys(file: string, where: string, obj: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      // typos like `asert:` would otherwise silently test nothing
      throw new SuiteError(
        file,
        at(where, `unknown key \`${key}\` (expected one of: ${allowed.join(", ")})`),
      );
    }
  }
}

function parseAsserts(file: string, where: string, raw: unknown): AssertionSpec[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new SuiteError(file, at(where, "assert must be a list"));
  return raw.map((a, i) => {
    try {
      return parseAssertion(a);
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

function judgeSpec(file: string, raw: unknown): JudgeSpec {
  if (raw === undefined) return {};
  if (!isMap(raw))
    throw new SuiteError(file, "`judge` must be a mapping with `model` and optionally `provider`");
  checkKeys(file, "judge", raw, ["model", "provider"]);
  if (raw.model !== undefined && typeof raw.model !== "string")
    throw new SuiteError(file, "judge.model must be a string");
  return {
    model: raw.model,
    provider: raw.provider === undefined ? undefined : providerSpec(file, raw.provider),
  };
}

function models(file: string, doc: Record<string, unknown>): string[] {
  if (doc.model !== undefined && doc.models !== undefined)
    throw new SuiteError(file, "use either `model` or `models`");
  const raw = doc.models ?? doc.model ?? "echo";
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length === 0 || !list.every((m) => typeof m === "string" && m)) {
    throw new SuiteError(file, "`models` must be a non-empty list of names");
  }
  return list as string[];
}

function temperatures(file: string, raw: unknown): number[] {
  if (raw === undefined) return [0];
  const list = Array.isArray(raw) ? raw : [raw];
  if (list.length === 0 || !list.every((t) => typeof t === "number" && t >= 0 && t <= 2)) {
    throw new SuiteError(file, "`temperatures` must be numbers between 0 and 2");
  }
  return list as number[];
}

async function readData(file: string): Promise<unknown> {
  const text = await readFile(file, "utf8");
  return file.endsWith(".json") ? JSON.parse(text) : parse(text);
}

/** .json/.yaml/.yml are parsed, anything else is text (minus the trailing newline) */
async function readFixture(file: string): Promise<unknown> {
  if (/\.(json|ya?ml)$/i.test(file)) return readData(file);
  return (await readFile(file, "utf8")).replace(/\r?\n$/, "");
}

async function loadFixtures(file: string, raw: unknown): Promise<Record<string, unknown>> {
  if (raw === undefined) return {};
  if (!isMap(raw)) throw new SuiteError(file, "`fixtures` must map names to file paths");
  const out: Record<string, unknown> = {};
  for (const [name, rel] of Object.entries(raw)) {
    if (typeof rel !== "string") throw new SuiteError(file, `fixtures.${name} must be a file path`);
    try {
      out[name] = await readFixture(path.resolve(path.dirname(file), rel));
    } catch (err) {
      throw new SuiteError(file, `fixtures.${name}: ${(err as Error).message}`);
    }
  }
  return out;
}

/**
 * `each: fixtures/rows.yaml` (or an inline list): one case per row, the row's
 * fields become vars. Rows can carry a `name` or `id` to get readable ids.
 */
async function eachCases(file: string, where: string, base: CaseSpec, raw: unknown): Promise<CaseSpec[]> {
  let rows: unknown = raw;
  if (typeof raw === "string") {
    try {
      rows = await readData(path.resolve(path.dirname(file), raw));
    } catch (err) {
      throw new SuiteError(file, at(where, `each: ${(err as Error).message}`));
    }
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new SuiteError(file, at(where, "each must be a non-empty list (or a file containing one)"));
  }
  return rows.map((row, j) => {
    if (!isMap(row)) throw new SuiteError(file, at(where, `each[${j}] must be a mapping`));
    const named = [row.name, row.id].find((v) => typeof v === "string" || typeof v === "number");
    const label = named ?? j + 1;
    return {
      name: `${base.name}: ${String(label)}`,
      vars: { ...base.vars, ...row },
      // shared specs; values get templated per instance, never mutated
      assert: base.assert,
      skip: base.skip,
      only: base.only,
    };
  });
}

/** vars values of the form `{ file: path }` get replaced by the file contents */
async function resolveVarFiles(file: string, where: string, vars: Vars): Promise<Vars> {
  const out: Vars = {};
  for (const [k, v] of Object.entries(vars)) {
    if (isMap(v) && Object.keys(v).length === 1 && typeof v.file === "string") {
      try {
        out[k] = await readFixture(path.resolve(path.dirname(file), v.file));
      } catch (err) {
        throw new SuiteError(file, at(where, `vars.${k}: ${(err as Error).message}`));
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** `json-schema: schemas/foo.json` -> load it relative to the suite file */
async function resolveSchemaFiles(file: string, cases: CaseSpec[]): Promise<void> {
  const dir = path.dirname(file);
  for (const [i, c] of cases.entries()) {
    for (const [j, spec] of c.assert.entries()) {
      if (spec.type !== "json-schema" || typeof spec.value !== "string") continue;
      try {
        spec.value = await readData(path.resolve(dir, spec.value));
      } catch (err) {
        throw new SuiteError(file, `cases[${i}].assert[${j}]: can't load schema: ${(err as Error).message}`);
      }
    }
  }
}

export async function loadSuite(file: string): Promise<Suite> {
  const doc = parse(await readFile(file, "utf8"));
  if (!isMap(doc)) throw new SuiteError(file, "expected a mapping at the top level");
  checkKeys(file, "", doc, SUITE_KEYS);
  if (typeof doc.prompt !== "string") throw new SuiteError(file, "`prompt` is required");
  if (!Array.isArray(doc.cases) || doc.cases.length === 0) {
    throw new SuiteError(file, "`cases` must be a non-empty list");
  }

  // suite-level assertions run for every case, before the case's own
  const shared = parseAsserts(file, "", doc.assert);
  const cases: CaseSpec[] = [];
  for (const [i, c] of doc.cases.entries()) {
    const where = `cases[${i}]`;
    if (!isMap(c)) throw new SuiteError(file, `cases[${i}] must be a mapping`);
    checkKeys(file, where, c, CASE_KEYS);
    if (c.vars !== undefined && !isMap(c.vars))
      throw new SuiteError(file, at(where, "vars must be a mapping"));
    const base: CaseSpec = {
      name: typeof c.name === "string" ? c.name : `case ${i + 1}`,
      vars: isMap(c.vars) ? c.vars : {},
      assert: [...shared, ...parseAsserts(file, where, c.assert)],
    };
    if (c.skip !== undefined) {
      if (typeof c.skip !== "boolean" && typeof c.skip !== "string") {
        throw new SuiteError(file, at(where, "skip must be true/false or a reason"));
      }
      base.skip = c.skip;
    }
    if (c.only !== undefined) {
      if (typeof c.only !== "boolean") throw new SuiteError(file, at(where, "only must be true/false"));
      base.only = c.only;
    }
    if (c.each === undefined) cases.push(base);
    else cases.push(...(await eachCases(file, where, base, c.each)));
  }

  // names make up the baseline key; two cases with one name would silently
  // compare against each other
  const seen = new Set<string>();
  for (const c of cases) {
    if (seen.has(c.name)) throw new SuiteError(file, `duplicate case name "${c.name}"`);
    seen.add(c.name);
  }

  await resolveSchemaFiles(file, cases);
  for (const [i, c] of cases.entries()) c.vars = await resolveVarFiles(file, `cases[${i}]`, c.vars);

  return {
    name: typeof doc.name === "string" ? doc.name : path.basename(file, path.extname(file)),
    file,
    description: typeof doc.description === "string" ? doc.description : undefined,
    provider: providerSpec(file, doc.provider),
    models: models(file, doc),
    temperatures: temperatures(file, doc.temperatures),
    system: typeof doc.system === "string" ? doc.system : undefined,
    prompt: doc.prompt,
    vars: await resolveVarFiles(file, "", isMap(doc.vars) ? doc.vars : {}),
    fixtures: await loadFixtures(file, doc.fixtures),
    judge: judgeSpec(file, doc.judge),
    cases,
  };
}
