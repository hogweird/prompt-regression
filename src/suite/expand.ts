import type { CheckSpec } from "../checks.js";
import { render } from "./template.js";
import type { Message, Suite } from "./types.js";

export interface TestInstance {
  /** human readable, for output */
  id: string;
  /** stable identity across runs, used to line results up with a baseline */
  key: string;
  suite: Suite;
  caseName: string;
  model: string;
  temperature: number;
  messages: Message[];
  assert: CheckSpec[];
}

export interface MatrixOverrides {
  models?: string[];
  temperatures?: number[];
}

export function instanceKey(suite: string, caseName: string, model: string, temperature: number): string {
  return [suite, caseName, model, temperature].join("::");
}

/** One instance per case × model × temperature, case-major so related rows stay together. */
export function expand(suite: Suite, overrides: MatrixOverrides = {}): TestInstance[] {
  const models = overrides.models?.length ? overrides.models : suite.models;
  const temperatures = overrides.temperatures?.length ? overrides.temperatures : suite.temperatures;
  const out: TestInstance[] = [];

  for (const c of suite.cases) {
    const vars = { ...suite.vars, fixtures: suite.fixtures, ...c.vars };
    const messages: Message[] = [];
    if (suite.system) messages.push({ role: "system", content: render(suite.system, vars) });
    messages.push({ role: "user", content: render(suite.prompt, vars) });

    for (const model of models) {
      for (const temperature of temperatures) {
        out.push({
          id: `${suite.name} › ${c.name} [${model} t=${temperature}]`,
          key: instanceKey(suite.name, c.name, model, temperature),
          suite,
          caseName: c.name,
          model,
          temperature,
          messages,
          assert: c.assert,
        });
      }
    }
  }
  return out;
}
