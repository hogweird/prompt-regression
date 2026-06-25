import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { init } from "../src/init.js";
import { runSuites } from "../src/runner.js";
import { loadSuite } from "../src/suite/load.js";

describe("init", () => {
  it("writes a config and a suite that passes", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pr-init-"));
    expect(await init(dir)).toEqual([
      { file: "prompt-regression.yaml", created: true },
      { file: path.join("prompts", "example.yaml"), created: true },
    ]);
    const config = await loadConfig(undefined, dir);
    expect(config.suites).toEqual(["prompts"]);
    const suite = await loadSuite(path.join(dir, "prompts", "example.yaml"));
    const results = await runSuites([suite], { cacheDir: null });
    expect(results.map((r) => r.passed)).toEqual([true, true]);
  });

  it("never overwrites", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pr-init-"));
    await writeFile(path.join(dir, "prompt-regression.yaml"), "suites: [mine]\n");
    const res = await init(dir);
    expect(res[0]).toEqual({ file: "prompt-regression.yaml", created: false });
    expect(await readFile(path.join(dir, "prompt-regression.yaml"), "utf8")).toBe("suites: [mine]\n");
  });
});
