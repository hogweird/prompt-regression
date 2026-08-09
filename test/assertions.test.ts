import { describe, expect, it } from "vitest";
import { parseAssertion, runAssertion } from "../src/assertions/index.js";

const check = (raw: unknown, output: string) => runAssertion(parseAssertion(raw), output, { input: "" });
const passes = async (raw: unknown, output: string) => (await check(raw, output)).pass;

describe("parseAssertion", () => {
  it("accepts shorthand and long form", () => {
    expect(parseAssertion({ contains: "x", ignoreCase: true })).toEqual({
      type: "contains",
      value: "x",
      negate: false,
      options: { ignoreCase: true },
    });
    expect(parseAssertion({ type: "regex", value: "a+" })).toEqual({
      type: "regex",
      value: "a+",
      negate: false,
      options: {},
    });
  });

  it("understands not- and not: true", () => {
    expect(parseAssertion({ "not-contains": "x" })).toMatchObject({ type: "contains", negate: true });
    expect(parseAssertion({ type: "regex", value: "x", not: true })).toMatchObject({
      type: "regex",
      negate: true,
    });
    expect(parseAssertion({ type: "not-regex", value: "x", not: true })).toMatchObject({ negate: false });
  });

  it("rejects junk", () => {
    expect(() => parseAssertion("contains")).toThrow();
    expect(() => parseAssertion({ banana: 1 })).toThrow(/unknown assertion/);
  });
});

describe("runAssertion", () => {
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

  it("a /g regex gives the same answer every time", async () => {
    // used to alternate: the compiled RegExp is cached and /g keeps lastIndex
    const spec = parseAssertion({ regex: "/thursday/gi" });
    const results = [];
    for (let i = 0; i < 4; i++)
      results.push((await runAssertion(spec, "Ships Thursday.", { input: "" })).pass);
    expect(results).toEqual([true, true, true, true]);
  });

  it("contains-any", async () => {
    expect(await passes({ "contains-any": ["sorry", "apolog"] }, "We apologise.")).toBe(true);
    expect((await check({ "contains-any": ["sorry", "apolog"] }, "ok")).message).toBe(
      'none of "sorry", "apolog"',
    );
    expect(await passes({ "not-contains-any": ["delve", "tapestry"] }, "plain words")).toBe(true);
  });

  it("max-length counts characters, not bytes", async () => {
    expect(await passes({ "max-length": 5 }, "  héllo \n")).toBe(true);
    const r = await check({ "max-length": 3 }, "hello");
    expect(r).toMatchObject({ pass: false, message: "5 chars > 3" });
    await expect(check({ "max-length": "lots" }, "x")).rejects.toThrow(/needs a number/);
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
