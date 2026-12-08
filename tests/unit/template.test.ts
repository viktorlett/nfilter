import { describe, expect, it } from "vitest";
import { renderTemplate, templateKeys } from "@/lib/template";

describe("renderTemplate", () => {
  it("fills placeholders from the row by column key", () => {
    expect(renderTemplate("Hi {{ name }}, plan {{plan}}", { name: "An", plan: "Pro" })).toBe("Hi An, plan Pro");
  });

  it("renders missing, null and boolean values", () => {
    expect(renderTemplate("[{{a}}][{{b}}][{{c}}]", { b: null, c: true })).toBe("[][][true]");
  });

  it("leaves text without placeholders unchanged", () => {
    expect(renderTemplate("Hello {name}", { name: "x" })).toBe("Hello {name}");
  });
});

describe("templateKeys", () => {
  it("lists every placeholder key in order", () => {
    expect(templateKeys("{{a}} {{ b }} {{a}}")).toEqual(["a", "b", "a"]);
    expect(templateKeys("none")).toEqual([]);
  });
});
