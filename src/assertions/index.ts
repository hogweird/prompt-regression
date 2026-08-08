import { isJson, jsonSchema } from "./json.js";
import { judge } from "./judge.js";
import { contains, containsAny, equals, maxLength, regex } from "./text.js";
import { ASSERTION_TYPES, type AssertionContext, type AssertionResult, type AssertionSpec } from "./types.js";

export type { AssertionContext, AssertionResult, AssertionSpec } from "./types.js";

export function parseAssertion(raw: unknown): AssertionSpec {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("assertion must be a mapping, e.g. `- contains: foo`");
  }
  const o = raw as Record<string, unknown>;
  let spec: AssertionSpec;
  if (typeof o.type === "string") {
    const { type, value, not, ...options } = o;
    spec = { type, value, negate: not === true, options };
  } else {
    // shorthand: `- contains: foo` (+ options next to it)
    const key = Object.keys(o).find((k) => ASSERTION_TYPES.includes(k.replace(/^not-/, "")));
    if (!key) throw new Error(`unknown assertion: ${JSON.stringify(o)}`);
    const { [key]: value, ...options } = o;
    spec = { type: key, value, negate: false, options };
  }
  if (spec.type.startsWith("not-")) {
    spec.type = spec.type.slice(4);
    spec.negate = !spec.negate;
  }
  if (!ASSERTION_TYPES.includes(spec.type)) throw new Error(`unknown assertion type: ${spec.type}`);
  return spec;
}

const sync: Record<string, (spec: AssertionSpec, output: string) => AssertionResult> = {
  equals,
  contains,
  "contains-any": containsAny,
  regex,
  "max-length": maxLength,
  "is-json": isJson,
  "json-schema": jsonSchema,
};

export async function runAssertion(
  spec: AssertionSpec,
  output: string,
  ctx: AssertionContext,
): Promise<AssertionResult> {
  const fn = sync[spec.type];
  const result = spec.type === "judge" ? await judge(spec, output, ctx) : fn ? fn(spec, output) : undefined;
  if (!result) throw new Error(`unknown assertion type: ${spec.type}`);
  if (!spec.negate) return result;
  // "not-contains: contains "x"" already says what went wrong
  return { type: `not-${spec.type}`, pass: !result.pass, message: result.message };
}
