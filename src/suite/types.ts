export type Role = "system" | "user" | "assistant";

export interface Message {
  role: Role;
  content: string;
}

export type Vars = Record<string, unknown>;

export interface CaseSpec {
  name: string;
  vars: Vars;
  assert: unknown[];
}

export interface Suite {
  name: string;
  file: string;
  description?: string;
  provider: string;
  model: string;
  system?: string;
  prompt: string;
  vars: Vars;
  cases: CaseSpec[];
}
