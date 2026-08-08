import { parseRegex } from "../regex.js";
import type { AssertionResult, AssertionSpec } from "./types.js";

export function quote(s: string, max = 80): string {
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

export function equals(spec: AssertionSpec, output: string): AssertionResult {
  const norm = normalizer(spec);
  const expected = String(spec.value);
  const pass = norm(output.trim()) === norm(expected.trim());
  return { type: "equals", pass, message: pass ? "output matches" : `expected ${quote(expected)}` };
}

export function contains(spec: AssertionSpec, output: string): AssertionResult {
  const norm = normalizer(spec);
  // a list means all of them
  const needles = (Array.isArray(spec.value) ? spec.value : [spec.value]).map(String);
  const missing = needles.filter((n) => !norm(output).includes(norm(n)));
  const pass = missing.length === 0;
  return {
    type: "contains",
    pass,
    message: pass
      ? `contains ${needles.map((n) => quote(n)).join(", ")}`
      : `missing ${missing.map((n) => quote(n)).join(", ")}`,
  };
}

export function containsAny(spec: AssertionSpec, output: string): AssertionResult {
  const norm = normalizer(spec);
  const needles = (Array.isArray(spec.value) ? spec.value : [spec.value]).map(String);
  const found = needles.find((n) => norm(output).includes(norm(n)));
  return {
    type: "contains-any",
    pass: found !== undefined,
    message:
      found !== undefined ? `contains ${quote(found)}` : `none of ${needles.map((n) => quote(n)).join(", ")}`,
  };
}

/** characters of the trimmed output; notification-sized replies and the like */
export function maxLength(spec: AssertionSpec, output: string): AssertionResult {
  const limit = Number(spec.value);
  if (!Number.isFinite(limit))
    throw new Error(`max-length needs a number, got ${JSON.stringify(spec.value)}`);
  const n = [...output.trim()].length;
  return { type: "max-length", pass: n <= limit, message: `${n} chars ${n <= limit ? "<=" : ">"} ${limit}` };
}

export function regex(spec: AssertionSpec, output: string): AssertionResult {
  const re = compiled(String(spec.value));
  const pass = re.test(output);
  return { type: "regex", pass, message: pass ? `matches ${re}` : `does not match ${re}` };
}

function normalizer(spec: AssertionSpec): (s: string) => string {
  return spec.options.ignoreCase === true ? (s) => s.toLowerCase() : (s) => s;
}
