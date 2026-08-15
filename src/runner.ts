import { runAssertion, type AssertionContext, type AssertionResult } from "./assertions/index.js";
import { cachedComplete, ResponseCache } from "./cache/cache.js";
import { mapPool } from "./pool.js";
import { createProvider, type Provider, type ProviderRegistry } from "./providers/index.js";
import { textMatcher } from "./regex.js";
import { expand, type MatrixOverrides, type TestInstance } from "./suite/expand.js";
import { SuiteError } from "./suite/load.js";
import type { Suite } from "./suite/types.js";
import type { TestResult } from "./types.js";

export type { TestResult } from "./types.js";

export interface RunOptions extends MatrixOverrides {
  /** overrides the suite's provider id, keeps its options */
  provider?: string;
  /** null disables caching */
  cacheDir?: string | null;
  /** max requests in flight across all suites (default 4) */
  concurrency?: number;
  /** judge model when neither the assertion nor the suite names one */
  judgeModel?: string;
  /** judge provider name when the suite doesn't set one (default: the suite's provider) */
  judgeProvider?: string;
  /** named providers from the project config */
  providers?: ProviderRegistry;
  /** only run instances whose id matches (substring or /regex/) */
  filter?: string;
  /** told what will run before anything does */
  onPlan?: (plan: Plan) => void;
  /** called as each test finishes, in completion order */
  onResult?: (result: TestResult, done: number, total: number) => void;
}

export interface Plan {
  selected: number;
  skipped: number;
  /** some case had `only: true`, everything else was left out */
  only: boolean;
}

interface Job {
  provider: Provider;
  judge: AssertionContext["judge"];
  t: TestInstance;
}

function lastUser(t: TestInstance): string {
  return t.messages.findLast((m) => m.role === "user")?.content ?? "";
}

async function runOne(cache: ResponseCache | null, { provider, judge, t }: Job): Promise<TestResult> {
  const base = {
    id: t.id,
    key: t.key,
    suite: t.suite.name,
    file: t.suite.file,
    case: t.caseName,
    model: t.model,
    temperature: t.temperature,
    messages: t.messages,
  };
  const started = performance.now();
  try {
    const req = { model: t.model, messages: t.messages, temperature: t.temperature };
    const { res, cached } = await cachedComplete(provider, cache, req);
    const ctx: AssertionContext = { input: lastUser(t), judge };
    const assertions: AssertionResult[] = [];
    for (const a of t.assert) assertions.push(await runAssertion(a, res.text, ctx));
    return {
      ...base,
      output: res.text,
      passed: assertions.every((a) => a.pass),
      assertions,
      latencyMs: Math.round(performance.now() - started),
      cached,
      usage: res.usage,
    };
  } catch (err) {
    return {
      ...base,
      output: "",
      passed: false,
      assertions: [],
      error: (err as Error).message,
      latencyMs: Math.round(performance.now() - started),
      cached: false,
    };
  }
}

export async function runSuites(suites: Suite[], opts: RunOptions = {}): Promise<TestResult[]> {
  const keep = opts.filter ? textMatcher(opts.filter) : () => true;
  const names = new Map<string, string>();
  for (const s of suites) {
    const other = names.get(s.name);
    if (other) throw new SuiteError(s.file, `suite name "${s.name}" is already used by ${other}`);
    names.set(s.name, s.file);
  }
  const cache = opts.cacheDir === null ? null : new ResponseCache(opts.cacheDir);
  // providers are created up front so config errors surface before anything runs
  const jobs: Job[] = [];
  for (const suite of suites) {
    const registry = opts.providers ?? {};
    const provider = createProvider(
      opts.provider ? { ...suite.provider, id: opts.provider } : suite.provider,
      registry,
    );
    const judgeSpec =
      suite.judge.provider ?? (opts.judgeProvider ? { id: opts.judgeProvider, options: {} } : undefined);
    const judgeProvider = judgeSpec ? createProvider(judgeSpec, registry) : provider;
    const judge = async (prompt: string, model?: string) => {
      const judgeModel = model ?? suite.judge.model ?? opts.judgeModel;
      if (!judgeModel)
        throw new Error("judge assertion needs a model: set judge.model in the suite or --judge-model");
      const req = {
        model: judgeModel,
        messages: [{ role: "user" as const, content: prompt }],
        temperature: 0,
      };
      return (await cachedComplete(judgeProvider, cache, req)).res.text;
    };
    for (const t of expand(suite, opts)) if (keep(t.id)) jobs.push({ provider, judge, t });
  }
  const only = jobs.some((j) => j.t.only);
  const selected = jobs.filter((j) => !j.t.skip && (!only || j.t.only));
  opts.onPlan?.({ selected: selected.length, skipped: jobs.length - selected.length, only });
  let done = 0;
  return mapPool(selected, opts.concurrency ?? 4, async (job) => {
    const result = await runOne(cache, job);
    opts.onResult?.(result, ++done, selected.length);
    return result;
  });
}
