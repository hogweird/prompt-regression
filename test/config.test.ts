import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

async function dirWith(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "pr-config-"));
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), text);
  }
  return dir;
}

describe("loadConfig", () => {
  it("is empty without a config file", async () => {
    expect(await loadConfig(undefined, await dirWith({}))).toEqual({ suites: [], judge: {} });
  });

  it("finds prompt-regression.yaml and resolves paths against it", async () => {
    const dir = await dirWith({
      "prompt-regression.yaml": "suites: [prompts]\ncacheDir: .cache/pr\nconcurrency: 2\njudge: { model: j }\n",
    });
    const cfg = await loadConfig(undefined, dir);
    expect(cfg).toMatchObject({ suites: ["prompts"], cacheDir: ".cache/pr", concurrency: 2, judge: { model: "j" } });

    const nested = await dirWith({ "ci/pr.yaml": "suites: ../prompts\n" });
    expect((await loadConfig("ci/pr.yaml", nested)).suites).toEqual(["prompts"]);
  });

  it.each([
    ["bogus: 1\n", /unknown key `bogus`/],
    ["concurrency: 0\n", /positive integer/],
    ["- a\n", /expected a mapping/],
  ])("rejects %j", async (yaml, msg) => {
    const dir = await dirWith({ "prompt-regression.yaml": yaml });
    await expect(loadConfig(undefined, dir)).rejects.toThrow(msg);
  });

  it("complains about a missing explicit config", async () => {
    await expect(loadConfig("nope.yaml", await dirWith({}))).rejects.toBeInstanceOf(ConfigError);
  });
});
