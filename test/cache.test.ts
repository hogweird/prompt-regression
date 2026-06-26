import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ResponseCache } from "../src/cache/cache.js";
import { sha256, stableStringify } from "../src/cache/hash.js";

describe("stableStringify", () => {
  it("sorts keys at every level", () => {
    expect(stableStringify({ b: 1, a: { d: [1, { z: 0, y: 1 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[1,{"y":1,"z":0}]},"b":1}',
    );
  });

  it("drops undefined like JSON.stringify", () => {
    expect(stableStringify({ a: undefined, b: 2 })).toBe('{"b":2}');
  });
});

describe("ResponseCache", () => {
  const req = { model: "m", messages: [{ role: "user" as const, content: "hi" }] };

  it("same request, same key", () => {
    const c = new ResponseCache("unused");
    expect(c.keyFor("mock", req)).toBe(c.keyFor("mock", { messages: req.messages, model: "m" }));
    expect(c.keyFor("mock", req)).not.toBe(c.keyFor("openai", req));
    expect(c.keyFor("mock", req)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("every request field is part of the key", () => {
    const c = new ResponseCache("unused");
    const base = c.keyFor("mock", req);
    expect(c.keyFor("mock", { ...req, temperature: 0.9 })).not.toBe(base);
    expect(c.keyFor("mock", { ...req, temperature: 0 })).not.toBe(
      c.keyFor("mock", { ...req, temperature: 0.9 }),
    );
    expect(c.keyFor("mock", { ...req, maxTokens: 10 })).not.toBe(base);
  });

  it("round-trips through disk", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pr-cache-"));
    const c = new ResponseCache(dir);
    const key = c.keyFor("mock", req);
    expect(await c.get(key)).toBeUndefined();
    await c.set(key, req, { text: "hello" });
    expect(await c.get(key)).toEqual({ text: "hello" });
    expect(await readdir(dir)).toEqual([key.slice(0, 2)]);
  });

  it("treats a corrupt entry as a miss", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pr-cache-"));
    const c = new ResponseCache(dir);
    const key = sha256("x");
    await c.set(key, req, { text: "ok" });
    await writeFile(path.join(dir, key.slice(0, 2), `${key}.json`), "{ nope");
    expect(await c.get(key)).toBeUndefined();
  });
});

describe("ResponseCache stats/clear", () => {
  const req = { model: "m", messages: [] };

  it("counts and clears entries", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pr-cache-"));
    const c = new ResponseCache(dir);
    await c.set(c.keyFor("mock", req), req, { text: "a" });
    await c.set(c.keyFor("mock", { ...req, temperature: 1 }), req, { text: "b" });
    expect((await c.stats()).entries).toBe(2);
    expect(await c.clear()).toBe(2);
    expect(await c.stats()).toEqual({ entries: 0, bytes: 0 });
  });

  it("leaves anything that isn't a cache entry alone", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pr-cache-"));
    await writeFile(path.join(dir, "README.md"), "mine");
    await mkdir(path.join(dir, "ab"));
    await writeFile(path.join(dir, "ab", "notes.json"), "{}");
    await mkdir(path.join(dir, "src"));
    const c = new ResponseCache(dir);
    await c.set("ab" + "0".repeat(62), req, { text: "x" });
    expect(await c.clear()).toBe(1);
    expect((await readdir(dir)).sort()).toEqual(["README.md", "ab", "src"]);
    expect(await readdir(path.join(dir, "ab"))).toEqual(["notes.json"]);
  });

  it("stats on a missing dir is zero", async () => {
    expect(await new ResponseCache("/nonexistent/pr-cache").stats()).toEqual({ entries: 0, bytes: 0 });
  });
});
