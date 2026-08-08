import type { AssertionSpec } from "../assertions/index.js";

export type Role = "system" | "user" | "assistant";

export interface Message {
  role: Role;
  content: string;
}

export type Vars = Record<string, unknown>;

export interface CaseSpec {
  name: string;
  vars: Vars;
  assert: AssertionSpec[];
  /** true or a reason */
  skip?: boolean | string;
  /** run only cases marked `only` (across all suites in the run) */
  only?: boolean;
}

export interface ProviderSpec {
  id: string;
  options: Record<string, unknown>;
}

export interface JudgeSpec {
  /** defaults to the suite's provider */
  provider?: ProviderSpec;
  model?: string;
}

export interface Suite {
  name: string;
  file: string;
  description?: string;
  provider: ProviderSpec;
  models: string[];
  temperatures: number[];
  system?: string;
  prompt: string;
  vars: Vars;
  judge: JudgeSpec;
  /** loaded fixture files, exposed to templates as {{fixtures.<name>}} */
  fixtures: Record<string, unknown>;
  cases: CaseSpec[];
}
