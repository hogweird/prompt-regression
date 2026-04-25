import { describe, expect, it } from "vitest";
import { parseCheck, runCheck } from "../src/checks.js";

const check = (raw: unknown, output: string) => runCheck(parseCheck(raw), output);

describe("parseCheck", () => {
  it("accepts shorthand and long form", () => {
    expect(parseCheck({ contains: "x", ignoreCase: true })).toEqual({
      type: "contains",
      value: "x",
      options: { ignoreCase: true },
    });
    expect(parseCheck({ type: "regex", value: "a+" })).toEqual({ type: "regex", value: "a+", options: {} });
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

  it("regex with and without slashes", () => {
    expect(check({ regex: "LH-\\d+" }, "tracking LH-123").pass).toBe(true);
    expect(check({ regex: "/sorry/i" }, "SORRY about that").pass).toBe(true);
    expect(check({ regex: "/sorry/" }, "SORRY about that").pass).toBe(false);
  });
});
