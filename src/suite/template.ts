import type { Vars } from "./types.js";

export class TemplateError extends Error {}

// \{{ is a literal "{{", for prompts that talk about templates themselves
const TAG = /\\\{\{|\{\{\s*([\w.-]+)\s*\}\}/g;

export function lookup(vars: Vars, key: string): unknown {
  let cur: unknown = vars;
  for (const part of key.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function stringify(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value, null, 2);
}

/**
 * Replaces {{name}} / {{a.b.c}} with values from vars. A missing variable is an
 * error rather than an empty string: a prompt with a silent hole in it is
 * exactly the kind of thing this tool is supposed to catch.
 */
export function render(template: string, vars: Vars): string {
  return template.replace(TAG, (match, key: string | undefined) => {
    if (key === undefined) return match.slice(1);
    const value = lookup(vars, key);
    if (value === undefined) throw new TemplateError(`undefined variable {{${key}}}`);
    return stringify(value);
  });
}
