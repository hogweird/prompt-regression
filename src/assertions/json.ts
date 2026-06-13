import { Ajv, type ValidateFunction } from "ajv";
import type { AssertionResult, AssertionSpec } from "./types.js";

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

export function isJson(_spec: AssertionSpec, output: string): AssertionResult {
  const parsed = parseJson(output);
  return {
    type: "is-json",
    pass: parsed.ok,
    message: parsed.ok ? "valid JSON" : `not JSON: ${parsed.error}`,
  };
}

export function jsonSchema(spec: AssertionSpec, output: string): AssertionResult {
  const type = "json-schema";
  const parsed = parseJson(output);
  if (!parsed.ok) return { type, pass: false, message: `not JSON: ${parsed.error}` };
  const validate = validatorFor(spec.value);
  if (validate(parsed.value)) return { type, pass: true, message: "matches schema" };
  const errors = (validate.errors ?? [])
    .slice(0, 3)
    .map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`);
  return { type, pass: false, message: errors.join("; ") };
}
