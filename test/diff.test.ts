import { describe, expect, it } from "vitest";
import { diffLines, diffWords, type DiffOp } from "../src/report/diff.js";

const rebuild = (ops: DiffOp[], side: "a" | "b") =>
  ops
    .filter((o) => o.op === "eq" || o.op === (side === "a" ? "del" : "ins"))
    .map((o) => o.text)
    .join("");

describe("diffLines", () => {
  it("handles an inserted line without marking everything after it", () => {
    // the old index-based diff marked every line after the insertion as changed
    const ops = diffLines("a\nb\nc\nd", "a\nNEW\nb\nc\nd");
    expect(ops).toEqual([
      { op: "eq", text: "a" },
      { op: "ins", text: "NEW" },
      { op: "eq", text: "b" },
      { op: "eq", text: "c" },
      { op: "eq", text: "d" },
    ]);
  });

  it("deletes and replaces", () => {
    expect(diffLines("x\ny\nz", "x\nz").filter((o) => o.op !== "eq")).toEqual([{ op: "del", text: "y" }]);
    expect(diffLines("same", "same")).toEqual([{ op: "eq", text: "same" }]);
    expect(
      diffLines("", "new")
        .map((o) => o.op)
        .sort(),
    ).toEqual(["del", "ins"]);
  });
});

describe("diffWords", () => {
  it("merges runs and keeps whitespace", () => {
    const a = "We shipped it yesterday, tracking LH-1.";
    const b = "We shipped your order today, tracking LH-1.";
    const ops = diffWords(a, b);
    expect(rebuild(ops, "a")).toBe(a);
    expect(rebuild(ops, "b")).toBe(b);
    expect(ops.filter((o) => o.op === "del").map((o) => o.text)).toEqual(["it yesterday, "]);
    expect(ops.filter((o) => o.op === "ins").map((o) => o.text)).toEqual(["your order today, "]);
  });

  it("round-trips random-ish edits", () => {
    const words = "the quick brown fox jumps over the lazy dog again and again".split(" ");
    for (let seed = 1; seed < 30; seed++) {
      const a = words.filter((_, i) => (i * seed) % 3 !== 0).join(" ");
      const b = words.filter((_, i) => (i + seed) % 4 !== 0).join("  ");
      const ops = diffWords(a, b);
      expect(rebuild(ops, "a")).toBe(a);
      expect(rebuild(ops, "b")).toBe(b);
    }
  });
});
