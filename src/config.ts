import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";

export interface ProjectConfig {
  /** where it was loaded from, undefined when there is no config file */
  file?: string;
  /** default paths for run/validate when none are given */
  suites: string[];
  cacheDir?: string;
  concurrency?: number;
  judge: { model?: string };
}

export const CONFIG_NAMES = ["prompt-regression.yaml", "prompt-regression.yml"];

export class ConfigError extends Error {}

const KEYS = ["suites", "cacheDir", "concurrency", "judge"];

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
  if (file === undefined || text === undefined) return { suites: [], judge: {} };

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
  if (raw.concurrency !== undefined && !(Number.isInteger(raw.concurrency) && (raw.concurrency as number) > 0)) {
    fail("concurrency must be a positive integer");
  }
  const judge = (raw.judge ?? {}) as Record<string, unknown>;
  if (judge.model !== undefined && typeof judge.model !== "string") fail("judge.model must be a string");

  return {
    file,
    suites: (suites as string[]).map(rel),
    cacheDir: raw.cacheDir === undefined ? undefined : rel(raw.cacheDir as string),
    concurrency: raw.concurrency as number | undefined,
    judge: { model: judge.model as string | undefined },
  };
}
