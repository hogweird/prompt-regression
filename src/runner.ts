import { runCheck, type CheckResult } from "./checks.js";
import { createProvider } from "./providers/index.js";
import { render } from "./suite/template.js";
import type { Message, Suite } from "./suite/types.js";

export interface CaseResult {
  suite: string;
  case: string;
  output: string;
  passed: boolean;
  checks: CheckResult[];
}

export interface RunOptions {
  /** overrides the suite's provider id, keeps its options */
  provider?: string;
  model?: string;
}

export async function runSuite(suite: Suite, opts: RunOptions = {}): Promise<CaseResult[]> {
  const provider = createProvider(opts.provider ? { ...suite.provider, id: opts.provider } : suite.provider);
  const model = opts.model ?? suite.model;
  const results: CaseResult[] = [];
  for (const c of suite.cases) {
    const vars = { ...suite.vars, ...c.vars };
    const messages: Message[] = [];
    if (suite.system) messages.push({ role: "system", content: render(suite.system, vars) });
    messages.push({ role: "user", content: render(suite.prompt, vars) });

    const res = await provider.complete({ model, messages, temperature: 0 });
    const checks = c.assert.map((a) => runCheck(a, res.text));
    results.push({
      suite: suite.name,
      case: c.name,
      output: res.text,
      passed: checks.every((x) => x.pass),
      checks,
    });
  }
  return results;
}
