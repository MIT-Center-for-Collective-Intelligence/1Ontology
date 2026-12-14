import { splitSkillMd } from "../../../src/lib/review/skillMd";

describe("a skill's SKILL.md", () => {
  it("reads the front matter apart from the body", () => {
    const { meta, body } = splitSkillMd(
      [
        "---",
        "name: vercel-react-best-practices",
        "description: React and Next.js performance guidelines.",
        "license: MIT",
        "metadata:",
        "  author: vercel",
        '  version: "1.0.0"',
        "---",
        "",
        "# Vercel React Best Practices",
        "",
        "Text.",
      ].join("\n"),
    );
    expect(meta).toEqual({
      name: "vercel-react-best-practices",
      description: "React and Next.js performance guidelines.",
      license: "MIT",
      author: "vercel",
      version: "1.0.0",
    });
    expect(body).toBe("# Vercel React Best Practices\n\nText.");
  });

  it("reads folded and literal blocks", () => {
    const { meta } = splitSkillMd(
      [
        "---",
        "description: >",
        "  Draws diagrams",
        "  in Excalidraw.",
        "notes: |",
        "  one",
        "  two",
        "---",
        "Body",
      ].join("\n"),
    );
    expect(meta.description).toBe("Draws diagrams in Excalidraw.");
    expect(meta.notes).toBe("one\ntwo");
  });

  it("leaves a file without front matter, or without its closing line, as it is", () => {
    expect(splitSkillMd("# Title\n\nText")).toEqual({
      meta: {},
      body: "# Title\n\nText",
    });
    expect(splitSkillMd("---\nname: x\n# no end")).toEqual({
      meta: {},
      body: "---\nname: x\n# no end",
    });
  });

  it("copes with Windows line ends and a byte-order mark", () => {
    const { meta, body } = splitSkillMd(
      "﻿---\r\nname: x\r\n---\r\nBody",
    );
    expect(meta).toEqual({ name: "x" });
    expect(body).toBe("Body");
  });
});
