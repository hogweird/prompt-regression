import { describe, expect, it } from "vitest";
import { render, TemplateError } from "../src/suite/template.js";

describe("render", () => {
  it("replaces simple and dotted vars", () => {
    expect(render("hi {{name}}, {{ user.city }}", { name: "ann", user: { city: "Oslo" } })).toBe(
      "hi ann, Oslo",
    );
  });

  it("stringifies non-strings", () => {
    expect(render("{{n}} {{b}} {{o}}", { n: 3, b: false, o: { a: 1 } })).toBe('3 false {\n  "a": 1\n}');
  });

  it("indexes into arrays with dots", () => {
    expect(render("{{xs.1}}", { xs: ["a", "b"] })).toBe("b");
  });

  it("\\{{ escapes a literal {{", () => {
    expect(render("jinja uses \\{{ x }} and we use {{y}}", { y: "this" })).toBe(
      "jinja uses {{ x }} and we use this",
    );
  });

  it("throws on missing vars", () => {
    expect(() => render("{{nope}}", {})).toThrow(TemplateError);
  });
});
