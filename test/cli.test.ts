import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main } from "../src/main.js";

// runs from the repo root, against the real examples
let out: string[];
let err: string[];

beforeEach(() => {
  out = [];
  err = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void out.push(a.join(" ") + "\n"));
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void err.push(a.join(" ") + "\n"));
});

afterEach(() => {
  vi.restoreAllMocks();
});

// picocolors may or may not be on depending on the environment
// eslint-disable-next-line no-control-regex
const stdout = () => out.join("").replace(/\x1b\[[0-9;]*m/g, "");

describe("cli", () => {
  it("runs a passing suite", async () => {
    expect(await main(["run", "--no-cache", "examples/support"])).toBe(0);
    expect(stdout()).toContain("✓ refund request");
    expect(stdout()).toMatch(/6 passed \(6 total/);
  });

  it("exits 1 on failures without a baseline", async () => {
    expect(await main(["run", "--no-cache", "examples/matrix"])).toBe(1);
    expect(stdout()).toContain("✗ delay notice [mock-small t=0.7]");
  });

  it("exits 0 against a baseline where the failures are old ones", async () => {
    const code = await main([
      "run",
      "--no-cache",
      "-c",
      "examples/prompt-regression.yaml",
      "-b",
      "examples/baseline.json",
    ]);
    expect(code).toBe(0);
    expect(stdout()).toContain("vs baseline: 2 still failing");
  });

  it("--fail-on overrides the default", async () => {
    const base = [
      "run",
      "--no-cache",
      "-c",
      "examples/prompt-regression.yaml",
      "-b",
      "examples/baseline.json",
    ];
    expect(await main([...base, "--fail-on", "failures"])).toBe(1);
    expect(await main(["run", "--no-cache", "examples/matrix", "--fail-on", "never"])).toBe(0);
    expect(await main(["run", "--no-cache", "examples/matrix", "--fail-on", "regressions"])).toBe(2);
    expect(await main(["run", "examples/matrix", "--fail-on", "sometimes"])).toBe(2);
  });

  it("writes json, html and markdown", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pr-cli-"));
    const args = [
      "run",
      "--no-cache",
      "examples/extraction",
      "-o",
      `${dir}/r.json`,
      "--html",
      `${dir}/r.html`,
    ];
    expect(await main([...args, "--markdown", `${dir}/s.md`])).toBe(0);
    expect(JSON.parse(await readFile(`${dir}/r.json`, "utf8")).summary.total).toBe(2);
    expect(await readFile(`${dir}/r.html`, "utf8")).toContain("<h2>extract-invoice");
    expect(await readFile(`${dir}/s.md`, "utf8")).toContain("all 2 passed");

    out = [];
    expect(await main(["report", `${dir}/r.json`, "--html", `${dir}/again.html`])).toBe(0);
    expect(stdout()).toContain("report written to");
  });

  it("validates", async () => {
    expect(await main(["validate", "examples"])).toBe(0);
    expect(stdout()).toContain("ok   examples/matrix/tone.yaml (1 cases, 4 runs)");
  });

  it("validate catches unknown provider names", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pr-cli-"));
    await writeFile(`${dir}/s.yaml`, "provider: mokc\nprompt: hi\ncases: [{}]\n");
    expect(await main(["validate", `${dir}/s.yaml`])).toBe(1);
    expect(stdout()).toContain('unknown provider "mokc" (known: mock, openai)');
    out = [];
    expect(await main(["validate", "-c", "examples/prompt-regression.yaml"])).toBe(0);
  });

  it("exits 2 with a message for user errors", async () => {
    expect(await main(["run", "nope/"])).toBe(2);
    expect(err.join("")).toContain("ENOENT");
    expect(await main(["run", "--bogus"])).toBe(2);
    expect(await main(["frobnicate"])).toBe(2);
    expect(await main(["run", "-u", "examples"])).toBe(2);
    expect(err.join("")).toContain("--update-baseline needs --baseline");
  });
});
