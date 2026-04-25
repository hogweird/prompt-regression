import { parseRegex } from "./regex.js";

export interface CheckSpec {
  type: string;
  value: unknown;
  options: Record<string, unknown>;
}

export interface CheckResult {
  type: string;
  pass: boolean;
  message: string;
}

const TYPES = ["equals", "contains", "regex"];

export function parseCheck(raw: unknown): CheckSpec {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("assertion must be a mapping, e.g. `- contains: foo`");
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.type === "string") {
    const { type, value, ...options } = o;
    return { type, value, options };
  }
  // shorthand: `- contains: foo` (+ options next to it)
  const type = Object.keys(o).find((k) => TYPES.includes(k));
  if (!type) throw new Error(`unknown assertion: ${JSON.stringify(o)}`);
  const { [type]: value, ...options } = o;
  return { type, value, options };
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

export function runCheck(spec: CheckSpec, output: string): CheckResult {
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
      const needle = String(spec.value);
      const pass = norm(output).includes(norm(needle));
      return { type, pass, message: pass ? `contains ${quote(needle)}` : `missing ${quote(needle)}` };
    }
    case "regex": {
      const re = compiled(String(spec.value));
      const pass = re.test(output);
      return { type, pass, message: pass ? `matches ${re}` : `does not match ${re}` };
    }
    default:
      throw new Error(`unknown assertion type: ${type}`);
  }
}
