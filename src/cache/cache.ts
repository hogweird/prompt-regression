import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CompletionRequest, CompletionResponse } from "../providers/types.js";
import { sha256, stableStringify } from "./hash.js";

export interface CacheEntry {
  key: string;
  createdAt: string;
  request: CompletionRequest;
  response: CompletionResponse;
}

export const DEFAULT_CACHE_DIR = ".prompt-regression/cache";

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
