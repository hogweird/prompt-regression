import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { providerTypes, type ProviderRegistry } from "./providers/index.js";

export interface ProjectConfig {
  /** where it was loaded from, undefined when there is no config file */
  file?: string;
  /** default paths for run/validate when none are given */
  suites: string[];
  cacheDir?: string;
  concurrency?: number;
  providers: ProviderRegistry;
  /** provider is a name: built-in or from `providers` */
  judge: { model?: string; provider?: string };
}

export const CONFIG_NAMES = ["prompt-regression.yaml", "prompt-regression.yml"];

export class ConfigError extends Error {}

const KEYS = ["suites", "cacheDir", "concurrency", "providers", "judge"];

async function readIfExists(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/**
 * Explicit path, or the first prompt-regression.y(a)ml in cwd. No walking up
 * the tree: CI runs from the repo root anyway and magic lookups are annoying
 * to debug. Paths inside are relative to the config file.
 */
export async function loadConfig(explicit?: string, cwd = process.cwd()): Promise<ProjectConfig> {
  let file: string | undefined;
  let text: string | undefined;
  if (explicit) {
    file = path.resolve(cwd, explicit);
    text = await readIfExists(file);
    if (text === undefined) throw new ConfigError(`config not found: ${explicit}`);
  } else {
    for (const name of CONFIG_NAMES) {
      text = await readIfExists(path.join(cwd, name));
      if (text !== undefined) {
        file = path.join(cwd, name);
        break;
      }
    }
  }
  if (file === undefined || text === undefined) return { suites: [], providers: {}, judge: {} };

  const fail = (msg: string): never => {
    throw new ConfigError(`${path.relative(cwd, file) || file}: ${msg}`);
  };
  const doc: unknown = parse(text) ?? {};
  if (typeof doc !== "object" || Array.isArray(doc)) fail("expected a mapping");
  const raw = doc as Record<string, unknown>;
  for (const key of Object.keys(raw)) if (!KEYS.includes(key)) fail(`unknown key \`${key}\``);

  const dir = path.dirname(file);
  const rel = (p: string) => path.relative(cwd, path.resolve(dir, p)) || ".";

  const suites = raw.suites === undefined ? [] : Array.isArray(raw.suites) ? raw.suites : [raw.suites];
  if (!suites.every((s) => typeof s === "string")) fail("suites must be paths");
  if (raw.cacheDir !== undefined && typeof raw.cacheDir !== "string") fail("cacheDir must be a path");
  if (
    raw.concurrency !== undefined &&
    !(Number.isInteger(raw.concurrency) && (raw.concurrency as number) > 0)
  ) {
    fail("concurrency must be a positive integer");
  }
  const providers: ProviderRegistry = {};
  const rawProviders = raw.providers ?? {};
  if (typeof rawProviders !== "object" || Array.isArray(rawProviders)) fail("providers must be a mapping");
  for (const [name, p] of Object.entries(rawProviders as Record<string, unknown>)) {
    if (typeof p !== "object" || p === null || Array.isArray(p)) fail(`providers.${name} must be a mapping`);
    const entry = p as Record<string, unknown>;
    if (typeof entry.type !== "string" || !providerTypes.includes(entry.type)) {
      fail(`providers.${name}.type must be one of: ${providerTypes.join(", ")}`);
    }
    // config files end up in git; keys don't belong there
    if ("apiKey" in entry)
      fail(`providers.${name}: put the key in an env var and set apiKeyEnv instead of apiKey`);
    providers[name] = entry as ProviderRegistry[string];
  }

  const judge = (raw.judge ?? {}) as Record<string, unknown>;
  if (judge.model !== undefined && typeof judge.model !== "string") fail("judge.model must be a string");
  if (judge.provider !== undefined && typeof judge.provider !== "string")
    fail("judge.provider must be a name");

  return {
    file,
    suites: (suites as string[]).map(rel),
    cacheDir: raw.cacheDir === undefined ? undefined : rel(raw.cacheDir as string),
    concurrency: raw.concurrency as number | undefined,
    providers,
    judge: { model: judge.model as string | undefined, provider: judge.provider as string | undefined },
  };
}
