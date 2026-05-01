import { Ajv, type ValidateFunction } from "ajv";
import { judgePrompt, parseVerdict } from "./judge.js";
import { parseRegex } from "./regex.js";

export interface CheckSpec {
  type: string;
  value: unknown;
  /** `not-contains`, `not-regex`, ... or `not: true` in long form */
  negate: boolean;
  options: Record<string, unknown>;
}

export interface CheckResult {
  type: string;
  pass: boolean;
  message: string;
  /** judge only */
  score?: number;
}

export interface CheckContext {
  /** what the model was asked (last user message), for the judge */
  input: string;
  /** sends a grading prompt to the judge model and returns its reply */
  judge?: (prompt: string, model?: string) => Promise<string>;
}

const TYPES = ["equals", "contains", "regex", "is-json", "json-schema", "judge"];

export function parseCheck(raw: unknown): CheckSpec {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("assertion must be a mapping, e.g. `- contains: foo`");
  }
  const o = raw as Record<string, unknown>;
  let spec: CheckSpec;
  if (typeof o.type === "string") {
    const { type, value, not, ...options } = o;
    spec = { type, value, negate: not === true, options };
  } else {
    // shorthand: `- contains: foo` (+ options next to it)
    const key = Object.keys(o).find((k) => TYPES.includes(k.replace(/^not-/, "")));
    if (!key) throw new Error(`unknown assertion: ${JSON.stringify(o)}`);
    const { [key]: value, ...options } = o;
    spec = { type: key, value, negate: false, options };
  }
  if (spec.type.startsWith("not-")) {
    spec.type = spec.type.slice(4);
    spec.negate = !spec.negate;
  }
  if (!TYPES.includes(spec.type)) throw new Error(`unknown assertion type: ${spec.type}`);
  return spec;
}

function quote(s: string, max = 80): string {
  const q = JSON.stringify(s);
  return q.length > max ? q.slice(0, max - 4) + '..."' : q;
}

// compiling the same pattern for every result adds up on big matrices
const regexCache = new Map<string, RegExp>();
function compiled(source: string): RegExp {
  let re = regexCache.get(source);
  if (!re) {
    re = parseRegex(source);
    regexCache.set(source, re);
  }
  return re;
}

// formats need ajv-formats; ignore them rather than blowing up on `format: email`
const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
const validators = new Map<string, ValidateFunction>();

function validatorFor(schema: unknown): ValidateFunction {
  const id = JSON.stringify(schema);
  let v = validators.get(id);
  if (!v) {
    v = ajv.compile(schema as object);
    validators.set(id, v);
  }
  return v;
}

/** Models love wrapping JSON in ```json fences even when told not to. Accept that. */
export function stripFences(text: string): string {
  const m = /^\s*```[\w-]*[ \t]*\n([\s\S]*?)\n?```\s*$/.exec(text);
  return m ? m[1]! : text;
}

function parseJson(output: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(stripFences(output).trim()) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function runCheck(spec: CheckSpec, output: string, ctx: CheckContext): Promise<CheckResult> {
  const result = spec.type === "judge" ? await judge(spec, output, ctx) : evaluate(spec, output);
  if (!spec.negate) return result;
  return {
    type: `not-${spec.type}`,
    pass: !result.pass,
    message: result.pass ? `should not have: ${result.message}` : result.message,
  };
}

async function judge(spec: CheckSpec, output: string, ctx: CheckContext): Promise<CheckResult> {
  const rubric = typeof spec.options.rubric === "string" ? spec.options.rubric : String(spec.value ?? "");
  if (!rubric.trim()) throw new Error("judge assertion needs a rubric");
  if (!ctx.judge) throw new Error("no judge configured");
  const threshold = typeof spec.options.threshold === "number" ? spec.options.threshold : 0.7;
  const model = typeof spec.options.model === "string" ? spec.options.model : undefined;

  const reply = await ctx.judge(judgePrompt(rubric, ctx.input, output), model);
  let verdict;
  try {
    verdict = parseVerdict(reply);
  } catch (err) {
    return { type: "judge", pass: false, message: (err as Error).message };
  }
  const pass = verdict.score >= threshold;
  const message = `score ${verdict.score.toFixed(2)} ${pass ? ">=" : "<"} ${threshold}${verdict.reason ? `: ${verdict.reason}` : ""}`;
  return { type: "judge", pass, message, score: verdict.score };
}

function evaluate(spec: CheckSpec, output: string): CheckResult {
  const ignoreCase = spec.options.ignoreCase === true;
  const norm = (s: string) => (ignoreCase ? s.toLowerCase() : s);
  const { type } = spec;

  switch (type) {
    case "equals": {
      const expected = String(spec.value);
      const pass = norm(output.trim()) === norm(expected.trim());
      return { type, pass, message: pass ? "output matches" : `expected ${quote(expected)}` };
    }
    case "contains": {
      // a list means all of them
      const needles = (Array.isArray(spec.value) ? spec.value : [spec.value]).map(String);
      const missing = needles.filter((n) => !norm(output).includes(norm(n)));
      const pass = missing.length === 0;
      return {
        type,
        pass,
        message: pass ? `contains ${needles.map((n) => quote(n)).join(", ")}` : `missing ${missing.map((n) => quote(n)).join(", ")}`,
      };
    }
    case "regex": {
      const re = compiled(String(spec.value));
      const pass = re.test(output);
      return { type, pass, message: pass ? `matches ${re}` : `does not match ${re}` };
    }
    case "is-json": {
      const parsed = parseJson(output);
      return { type, pass: parsed.ok, message: parsed.ok ? "valid JSON" : `not JSON: ${parsed.error}` };
    }
    case "json-schema": {
      const parsed = parseJson(output);
      if (!parsed.ok) return { type, pass: false, message: `not JSON: ${parsed.error}` };
      const validate = validatorFor(spec.value);
      if (validate(parsed.value)) return { type, pass: true, message: "matches schema" };
      const errors = (validate.errors ?? [])
        .slice(0, 3)
        .map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`);
      return { type, pass: false, message: errors.join("; ") };
    }
    default:
      throw new Error(`unknown assertion type: ${type}`);
  }
}
