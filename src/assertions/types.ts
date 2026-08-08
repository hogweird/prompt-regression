export interface AssertionSpec {
  type: string;
  value: unknown;
  /** `not-contains`, `not-regex`, ... or `not: true` in long form */
  negate: boolean;
  options: Record<string, unknown>;
}

export interface AssertionResult {
  type: string;
  pass: boolean;
  message: string;
  /** judge only */
  score?: number;
}

export interface AssertionContext {
  /** what the model was asked (last user message), for the judge */
  input: string;
  /** sends a grading prompt to the judge model and returns its reply */
  judge?: (prompt: string, model?: string) => Promise<string>;
}

export const ASSERTION_TYPES = [
  "equals",
  "contains",
  "contains-any",
  "regex",
  "max-length",
  "is-json",
  "json-schema",
  "judge",
];
