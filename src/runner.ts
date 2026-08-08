import { ResponseCache } from "./cache/cache.js";
import { runAssertion, type AssertionContext, type AssertionResult } from "./assertions/index.js";
import { mapPool } from "./pool.js";
import { looksLikeRegex, parseRegex } from "./regex.js";
import {
  createProvider,
  type CompletionRequest,
  type CompletionResponse,
  type Provider,
  type ProviderRegistry,
} from "./providers/index.js";
import type { Usage } from "./providers/types.js";
import { expand, type MatrixOverrides, type TestInstance } from "./suite/expand.js";
import { SuiteError } from "./suite/load.js";
import type { Message, Suite } from "./suite/types.js";

export interface TestResult {
  id: string;
  key: string;
  suite: string;
  file: string;
  case: string;
  model: string;
  temperature: number;
  /** the rendered conversation; missing in results files from before 0.1 */
  messages?: Message[];
  output: string;
  passed: boolean;
  assertions: AssertionResult[];
  error?: string;
  latencyMs: number;
  cached: boolean;
  /** as reported by the provider, for the test's own request (judge calls not included) */
  usage?: Usage;
}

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

async function complete(
  provider: Provider,
  cache: ResponseCache | null,
  req: CompletionRequest,
): Promise<{ res: CompletionResponse; cached: boolean }> {
  if (!cache) return { res: await provider.complete(req), cached: false };
  const key = cache.keyFor(provider.cacheId, req);
  const hit = await cache.get(key);
  if (hit) return { res: hit, cached: true };
  const res = await provider.complete(req);
  await cache.set(key, req, res);
  return { res, cached: false };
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
    const { res, cached } = await complete(provider, cache, req);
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

function matcher(filter: string | undefined): (id: string) => boolean {
  if (!filter) return () => true;
  if (looksLikeRegex(filter)) {
    const re = parseRegex(filter);
    return (id) => re.test(id);
  }
  const needle = filter.toLowerCase();
  return (id) => id.toLowerCase().includes(needle);
}

export async function runSuites(suites: Suite[], opts: RunOptions = {}): Promise<TestResult[]> {
  const keep = matcher(opts.filter);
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
      return (await complete(judgeProvider, cache, req)).res.text;
    };
    for (const t of expand(suite, opts)) if (keep(t.id)) jobs.push({ provider, judge, t });
  }
  const only = jobs.some((j) => j.t.only);
  const selected = jobs.filter((j) => !j.t.skip && (!only || j.t.only));
  opts.onPlan?.({ selected: selected.length, skipped: jobs.length - selected.length, only });
  return mapPool(selected, opts.concurrency ?? 4, (job) => runOne(cache, job));
}
