import { runCheck, type CheckResult } from "./checks.js";
import { createProvider, type Provider } from "./providers/index.js";
import { expand, type MatrixOverrides, type TestInstance } from "./suite/expand.js";
import type { Suite } from "./suite/types.js";

export interface TestResult {
  id: string;
  key: string;
  suite: string;
  file: string;
  case: string;
  model: string;
  temperature: number;
  output: string;
  passed: boolean;
  checks: CheckResult[];
  error?: string;
  latencyMs: number;
}

export interface RunOptions extends MatrixOverrides {
  /** overrides the suite's provider id, keeps its options */
  provider?: string;
}

async function runOne(provider: Provider, t: TestInstance): Promise<TestResult> {
  const base = {
    id: t.id,
    key: t.key,
    suite: t.suite.name,
    file: t.suite.file,
    case: t.caseName,
    model: t.model,
    temperature: t.temperature,
  };
  const started = performance.now();
  try {
    const res = await provider.complete({ model: t.model, messages: t.messages, temperature: t.temperature });
    const checks = t.assert.map((a) => runCheck(a, res.text));
    return {
      ...base,
      output: res.text,
      passed: checks.every((c) => c.pass),
      checks,
      latencyMs: Math.round(performance.now() - started),
    };
  } catch (err) {
    return {
      ...base,
      output: "",
      passed: false,
      checks: [],
      error: (err as Error).message,
      latencyMs: Math.round(performance.now() - started),
    };
  }
}

export async function runSuite(suite: Suite, opts: RunOptions = {}): Promise<TestResult[]> {
  const provider = createProvider(opts.provider ? { ...suite.provider, id: opts.provider } : suite.provider);
  const results: TestResult[] = [];
  for (const t of expand(suite, opts)) results.push(await runOne(provider, t));
  return results;
}
