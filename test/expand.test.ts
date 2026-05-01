import { describe, expect, it } from "vitest";
import { expand } from "../src/suite/expand.js";
import type { Suite } from "../src/suite/types.js";

const suite: Suite = {
  name: "s",
  file: "s.yaml",
  provider: { id: "mock", options: {} },
  models: ["a", "b"],
  temperatures: [0, 1],
  system: "sys {{x}}",
  prompt: "user {{x}} {{y}}",
  vars: { x: "X" },
  fixtures: {},
  judge: {},
  cases: [
    { name: "one", vars: { y: 1 }, assert: [] },
    { name: "two", vars: { y: 2, x: "override" }, assert: [] },
  ],
};

describe("expand", () => {
  it("is case-major over models and temperatures", () => {
    const ids = expand(suite).map((t) => t.id);
    expect(ids).toEqual([
      "s › one [a t=0]",
      "s › one [a t=1]",
      "s › one [b t=0]",
      "s › one [b t=1]",
      "s › two [a t=0]",
      "s › two [a t=1]",
      "s › two [b t=0]",
      "s › two [b t=1]",
    ]);
  });

  it("renders messages with case vars over suite vars", () => {
    const [first] = expand(suite);
    expect(first!.messages).toEqual([
      { role: "system", content: "sys X" },
      { role: "user", content: "user X 1" },
    ]);
    expect(expand(suite)[4]!.messages[1]!.content).toBe("user override 2");
  });

  it("applies overrides", () => {
    const out = expand(suite, { models: ["z"], temperatures: [0.5] });
    expect(out.map((t) => t.key)).toEqual(["s::one::z::0.5", "s::two::z::0.5"]);
  });
});
