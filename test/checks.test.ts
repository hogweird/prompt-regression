import { describe, expect, it } from "vitest";
import { parseCheck, runCheck } from "../src/checks.js";

const check = (raw: unknown, output: string) => runCheck(parseCheck(raw), output);

describe("parseCheck", () => {
  it("accepts shorthand and long form", () => {
    expect(parseCheck({ contains: "x", ignoreCase: true })).toEqual({
      type: "contains",
      value: "x",
      negate: false,
      options: { ignoreCase: true },
    });
    expect(parseCheck({ type: "regex", value: "a+" })).toEqual({
      type: "regex",
      value: "a+",
      negate: false,
      options: {},
    });
  });

  it("understands not- and not: true", () => {
    expect(parseCheck({ "not-contains": "x" })).toMatchObject({ type: "contains", negate: true });
    expect(parseCheck({ type: "regex", value: "x", not: true })).toMatchObject({ type: "regex", negate: true });
    expect(parseCheck({ type: "not-regex", value: "x", not: true })).toMatchObject({ negate: false });
  });

  it("rejects junk", () => {
    expect(() => parseCheck("contains")).toThrow();
    expect(() => parseCheck({ banana: 1 })).toThrow(/unknown assertion/);
  });
});

describe("runCheck", () => {
  it("equals trims whitespace", () => {
    expect(check({ equals: "yes" }, "  yes\n").pass).toBe(true);
    expect(check({ equals: "yes" }, "Yes").pass).toBe(false);
    expect(check({ equals: "yes", ignoreCase: true }, "Yes").pass).toBe(true);
  });

  it("contains", () => {
    expect(check({ contains: "refund" }, "a refund was issued").pass).toBe(true);
    const r = check({ contains: "refund" }, "no luck");
    expect(r.pass).toBe(false);
    expect(r.message).toBe('missing "refund"');
  });

  it("contains with a list needs all of them", () => {
    expect(check({ contains: ["a", "b"] }, "a b").pass).toBe(true);
    const r = check({ contains: ["a", "b", "c"] }, "a");
    expect(r.pass).toBe(false);
    expect(r.message).toBe('missing "b", "c"');
  });

  it("negation", () => {
    expect(check({ "not-contains": "as an AI" }, "Sure, here you go").pass).toBe(true);
    const r = check({ "not-contains": "as an AI" }, "Well, as an AI...");
    expect(r.pass).toBe(false);
    expect(r.type).toBe("not-contains");
  });

  it("regex with and without slashes", () => {
    expect(check({ regex: "LH-\\d+" }, "tracking LH-123").pass).toBe(true);
    expect(check({ regex: "/sorry/i" }, "SORRY about that").pass).toBe(true);
    expect(check({ regex: "/sorry/" }, "SORRY about that").pass).toBe(false);
  });
});

describe("json", () => {
  const schema = {
    type: "object",
    required: ["total", "currency"],
    properties: { total: { type: "number" }, currency: { enum: ["EUR", "USD"] } },
  };

  it("is-json", () => {
    expect(check({ "is-json": true }, '{"a":1}').pass).toBe(true);
    expect(check({ "is-json": true }, "sure! {a:1}").message).toMatch(/^not JSON/);
  });

  it("json-schema passes and fails with a useful message", () => {
    expect(check({ "json-schema": schema }, '{"total": 12.5, "currency": "EUR"}').pass).toBe(true);
    const r = check({ "json-schema": schema }, '{"total": "12.5", "currency": "GBP"}');
    expect(r.pass).toBe(false);
    expect(r.message).toContain("/total must be number");
    expect(r.message).toContain("/currency must be equal to one of the allowed values");
  });

  it("looks inside ```json fences", () => {
    const out = '```json\n{"total": 3, "currency": "USD"}\n```';
    expect(check({ "json-schema": schema }, out).pass).toBe(true);
    expect(check({ "is-json": true }, "```\n[1, 2]\n```\n").pass).toBe(true);
  });

  it("ignores formats instead of throwing", () => {
    const s = { type: "string", format: "email" };
    expect(check({ "json-schema": s }, '"not an email"').pass).toBe(true);
  });
});
