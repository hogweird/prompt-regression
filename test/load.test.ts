import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadSuite, SuiteError } from "../src/suite/load.js";

/** writes files into a fresh temp dir, returns the path of the first one */
async function files(entries: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "pr-load-"));
  for (const [name, text] of Object.entries(entries)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), text);
  }
  return path.join(dir, Object.keys(entries)[0]!);
}

describe("loadSuite", () => {
  it("fills in defaults", async () => {
    const s = await loadSuite(
      await files({ "hello.yaml": "prompt: hi\ncases:\n  - assert: [{contains: hi}]\n" }),
    );
    expect(s).toMatchObject({
      name: "hello",
      provider: { id: "mock", options: {} },
      models: ["echo"],
      temperatures: [0],
      cases: [{ name: "case 1", vars: {} }],
    });
  });

  it("loads fixtures and {file:} vars relative to the suite", async () => {
    const file = await files({
      "s/suite.yaml": [
        "prompt: '{{doc}} {{fixtures.cfg.port}}'",
        "fixtures:",
        "  cfg: data/cfg.json",
        "  notes: data/notes.md",
        "cases:",
        "  - vars: { doc: { file: data/notes.md } }",
      ].join("\n"),
      "s/data/cfg.json": '{"port": 8080}',
      "s/data/notes.md": "some notes\n",
    });
    const s = await loadSuite(file);
    expect(s.fixtures).toEqual({ cfg: { port: 8080 }, notes: "some notes" });
    expect(s.cases[0]!.vars.doc).toBe("some notes");
  });

  it("expands each: rows into cases", async () => {
    const file = await files({
      "suite.yaml": [
        "prompt: '{{q}}'",
        "cases:",
        "  - name: q",
        "    vars: { lang: en }",
        "    each: rows.yaml",
        "    assert: [{ contains: '{{a}}' }]",
      ].join("\n"),
      "rows.yaml": "- { name: one, q: '1+1', a: '2' }\n- { q: '2+2', a: '4' }\n",
    });
    const s = await loadSuite(file);
    expect(s.cases.map((c) => c.name)).toEqual(["q: one", "q: 2"]);
    expect(s.cases[1]!.vars).toEqual({ lang: "en", q: "2+2", a: "4" });
  });

  it("suite-level assert goes first in every case", async () => {
    const file = await files({
      "suite.yaml":
        "prompt: x\nassert: [{ not-contains: oops }]\ncases:\n  - assert: [{ contains: x }]\n  - {}\n",
    });
    const s = await loadSuite(file);
    expect(s.cases.map((c) => c.assert.map((a) => a.type))).toEqual([["contains", "contains"], ["contains"]]);
    expect(s.cases[0]!.assert[0]!.negate).toBe(true);
  });

  it("loads json-schema files", async () => {
    const file = await files({
      "suite.yaml": "prompt: x\ncases:\n  - assert: [{ json-schema: schema.json }]\n",
      "schema.json": '{"type": "object"}',
    });
    expect((await loadSuite(file)).cases[0]!.assert[0]!.value).toEqual({ type: "object" });
  });

  it.each([
    ["prompt: x\ncases: []\n", /non-empty list/],
    ["cases:\n  - {}\n", /`prompt` is required/],
    ["prompt: x\ncases:\n  - asert: []\n", /cases\[0\]: unknown key `asert`/],
    ["prompt: x\nmodel: a\nmodels: [b]\ncases: [{}]\n", /either `model` or `models`/],
    ["prompt: x\ntemperatures: [5]\ncases: [{}]\n", /between 0 and 2/],
    ["prompt: x\ncases:\n  - each: missing.yaml\n", /cases\[0\]: each: ENOENT/],
    ["prompt: x\ncases:\n  - assert: [{ json-schema: nope.json }]\n", /can't load schema/],
    ["prompt: x\ncases:\n  - name: a\n  - name: a\n", /duplicate case name "a"/],
    ["prompt: x\ncases:\n  - skip: 3\n", /skip must be true\/false or a reason/],
    ["prompt: x\ncases:\n  - name: q\n    each: [{ name: 1 }, { name: 1 }]\n", /duplicate case name "q: 1"/],
  ])("rejects %j", async (yaml, message) => {
    const file = await files({ "bad.yaml": yaml });
    const err = await loadSuite(file).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SuiteError);
    expect((err as Error).message).toMatch(message);
  });
});
