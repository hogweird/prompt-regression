import { mkdir, readdir, readFile, rename, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CompletionRequest, CompletionResponse, Provider } from "../providers/types.js";
import { sha256, stableStringify } from "./hash.js";

export interface CacheEntry {
  key: string;
  createdAt: string;
  request: CompletionRequest;
  response: CompletionResponse;
}

export const DEFAULT_CACHE_DIR = ".prompt-regression/cache";

const SHARD = /^[0-9a-f]{2}$/;
const ENTRY = /^[0-9a-f]{64}\.json$/;

export interface CacheStats {
  entries: number;
  bytes: number;
}

/**
 * One JSON file per request under <dir>/<first two hex chars>/<sha256>.json.
 * Boring on purpose: easy to inspect, easy to delete, git-ignorable.
 */
export class ResponseCache {
  constructor(readonly dir: string = DEFAULT_CACHE_DIR) {}

  keyFor(providerId: string, req: CompletionRequest): string {
    // hash the whole request: anything that can change the answer has to be in here
    return sha256(stableStringify({ v: 1, provider: providerId, request: req }));
  }

  private pathFor(key: string): string {
    return path.join(this.dir, key.slice(0, 2), `${key}.json`);
  }

  async get(key: string): Promise<CompletionResponse | undefined> {
    let text: string;
    try {
      text = await readFile(this.pathFor(key), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw err;
    }
    try {
      return (JSON.parse(text) as CacheEntry).response;
    } catch {
      return undefined; // half-written or hand-edited file, just refetch
    }
  }

  /** every entry file, as [shard dir, file name] */
  private async entries(): Promise<[string, string][]> {
    let shards: string[];
    try {
      shards = (await readdir(this.dir)).filter((d) => SHARD.test(d));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
    const out: [string, string][] = [];
    for (const shard of shards) {
      const dir = path.join(this.dir, shard);
      for (const name of await readdir(dir)) if (ENTRY.test(name)) out.push([dir, name]);
    }
    return out;
  }

  async stats(): Promise<CacheStats> {
    let bytes = 0;
    const entries = await this.entries();
    for (const [dir, name] of entries) bytes += (await stat(path.join(dir, name))).size;
    return { entries: entries.length, bytes };
  }

  /**
   * Deletes cache entries and nothing else: only <hex2>/<sha256>.json files,
   * then the shard dirs if they ended up empty. `--cache-dir .` by mistake
   * must not take the project with it.
   */
  async clear(): Promise<number> {
    const entries = await this.entries();
    for (const [dir, name] of entries) await unlink(path.join(dir, name));
    for (const dir of new Set(entries.map(([d]) => d))) {
      await rmdir(dir).catch(() => {}); // not empty: someone put something there, leave it
    }
    return entries.length;
  }

  async set(key: string, request: CompletionRequest, response: CompletionResponse): Promise<void> {
    const file = this.pathFor(key);
    await mkdir(path.dirname(file), { recursive: true });
    const entry: CacheEntry = { key, createdAt: new Date().toISOString(), request, response };
    // write + rename so concurrent runs never see a partial file
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(entry, null, 2));
    await rename(tmp, file);
  }
}

/** provider.complete with the cache in front; a null cache just calls through */
export async function cachedComplete(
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
