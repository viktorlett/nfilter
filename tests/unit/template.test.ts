import { describe, expect, it } from "vitest";
import { renderTemplate, templateKeys, unknownPlaceholders } from "@/lib/template";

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

describe("form link placeholders", () => {
  it("reads {{form_link}} and {{form_link:<key>}} as keys", () => {
    expect(templateKeys("Go {{form_link}} or {{ form_link:survey_2 }}, {{name}}")).toEqual(["form_link", "form_link:survey_2", "name"]);
  });

  it("fills them like any other value", () => {
    expect(renderTemplate("{{form_link:survey}}", { "form_link:survey": "https://x.test/?a=1" })).toBe("https://x.test/?a=1");
  });

  it("leaves malformed ones alone", () => {
    expect(templateKeys("{{form_link:}} {{form_link:Bad-Key}} {{a:b:c}}")).toEqual([]);
  });
});

describe("unknownPlaceholders", () => {
  it("lists unknown keys from every text once, ignoring missing texts", () => {
    expect(unknownPlaceholders(["name", "form_link"], "Hi {{name}} {{city}}", null, "{{city}} {{form_link}} {{form_link:x}}")).toEqual([
      "city",
      "form_link:x",
    ]);
  });
});
