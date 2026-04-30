import { ResponseCache } from "./cache/cache.js";
import { runCheck, type CheckResult } from "./checks.js";
import { mapPool } from "./pool.js";
import { createProvider, type CompletionRequest, type CompletionResponse, type Provider } from "./providers/index.js";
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
  cached: boolean;
}

export interface RunOptions extends MatrixOverrides {
  /** overrides the suite's provider id, keeps its options */
  provider?: string;
  /** null disables caching */
  cacheDir?: string | null;
  /** max requests in flight across all suites (default 4) */
  concurrency?: number;
}

async function complete(
  provider: Provider,
  cache: ResponseCache | null,
  req: CompletionRequest,
): Promise<{ res: CompletionResponse; cached: boolean }> {
  if (!cache) return { res: await provider.complete(req), cached: false };
  const key = cache.keyFor(provider.id, req);
  const hit = await cache.get(key);
  if (hit) return { res: hit, cached: true };
  const res = await provider.complete(req);
  await cache.set(key, req, res);
  return { res, cached: false };
}

async function runOne(provider: Provider, cache: ResponseCache | null, t: TestInstance): Promise<TestResult> {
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
    const req = { model: t.model, messages: t.messages, temperature: t.temperature };
    const { res, cached } = await complete(provider, cache, req);
    const checks = t.assert.map((a) => runCheck(a, res.text));
    return {
      ...base,
      output: res.text,
      passed: checks.every((c) => c.pass),
      checks,
      latencyMs: Math.round(performance.now() - started),
      cached,
    };
  } catch (err) {
    return {
      ...base,
      output: "",
      passed: false,
      checks: [],
      error: (err as Error).message,
      latencyMs: Math.round(performance.now() - started),
      cached: false,
    };
  }
}

export async function runSuites(suites: Suite[], opts: RunOptions = {}): Promise<TestResult[]> {
  const cache = opts.cacheDir === null ? null : new ResponseCache(opts.cacheDir);
  // providers are created up front so config errors surface before anything runs
  const jobs: { provider: Provider; t: TestInstance }[] = [];
  for (const suite of suites) {
    const provider = createProvider(opts.provider ? { ...suite.provider, id: opts.provider } : suite.provider);
    for (const t of expand(suite, opts)) jobs.push({ provider, t });
  }
  return mapPool(jobs, opts.concurrency ?? 4, ({ provider, t }) => runOne(provider, cache, t));
}
