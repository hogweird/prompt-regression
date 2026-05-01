import { describe, expect, it } from "vitest";
import { parseCheck, runCheck } from "../src/checks.js";

const check = (raw: unknown, output: string) => runCheck(parseCheck(raw), output, { input: "" });
const passes = async (raw: unknown, output: string) => (await check(raw, output)).pass;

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
  it("equals trims whitespace", async () => {
    expect(await passes({ equals: "yes" }, "  yes\n")).toBe(true);
    expect(await passes({ equals: "yes" }, "Yes")).toBe(false);
    expect(await passes({ equals: "yes", ignoreCase: true }, "Yes")).toBe(true);
  });

  it("contains", async () => {
    expect(await passes({ contains: "refund" }, "a refund was issued")).toBe(true);
    const r = await check({ contains: "refund" }, "no luck");
    expect(r.pass).toBe(false);
    expect(r.message).toBe('missing "refund"');
  });

  it("contains with a list needs all of them", async () => {
    expect(await passes({ contains: ["a", "b"] }, "a b")).toBe(true);
    const r = await check({ contains: ["a", "b", "c"] }, "a");
    expect(r.pass).toBe(false);
    expect(r.message).toBe('missing "b", "c"');
  });

  it("negation", async () => {
    expect(await passes({ "not-contains": "as an AI" }, "Sure, here you go")).toBe(true);
    const r = await check({ "not-contains": "as an AI" }, "Well, as an AI...");
    expect(r.pass).toBe(false);
    expect(r.type).toBe("not-contains");
  });

  it("regex with and without slashes", async () => {
    expect(await passes({ regex: "LH-\\d+" }, "tracking LH-123")).toBe(true);
    expect(await passes({ regex: "/sorry/i" }, "SORRY about that")).toBe(true);
    expect(await passes({ regex: "/sorry/" }, "SORRY about that")).toBe(false);
  });
});

describe("json", () => {
  const schema = {
    type: "object",
    required: ["total", "currency"],
    properties: { total: { type: "number" }, currency: { enum: ["EUR", "USD"] } },
  };

  it("is-json", async () => {
    expect(await passes({ "is-json": true }, '{"a":1}')).toBe(true);
    expect((await check({ "is-json": true }, "sure! {a:1}")).message).toMatch(/^not JSON/);
  });

  it("json-schema passes and fails with a useful message", async () => {
    expect(await passes({ "json-schema": schema }, '{"total": 12.5, "currency": "EUR"}')).toBe(true);
    const r = await check({ "json-schema": schema }, '{"total": "12.5", "currency": "GBP"}');
    expect(r.pass).toBe(false);
    expect(r.message).toContain("/total must be number");
    expect(r.message).toContain("/currency must be equal to one of the allowed values");
  });

  it("looks inside ```json fences", async () => {
    const out = '```json\n{"total": 3, "currency": "USD"}\n```';
    expect(await passes({ "json-schema": schema }, out)).toBe(true);
    expect(await passes({ "is-json": true }, "```\n[1, 2]\n```\n")).toBe(true);
  });

  it("ignores formats instead of throwing", async () => {
    const s = { type: "string", format: "email" };
    expect(await passes({ "json-schema": s }, '"not an email"')).toBe(true);
  });
});
