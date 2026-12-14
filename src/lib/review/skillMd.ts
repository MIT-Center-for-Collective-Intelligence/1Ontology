/**
 * A skill's SKILL.md: its YAML front matter (name, description, license,
 * metadata…) apart from the Markdown body. Rendered as Markdown as it is, the
 * front matter shows as a rule and one bold paragraph, so it is read here.
 * Only simple `key: value` lines are read, nested ones flattened to their own
 * key, with `>` and `|` blocks; anything else is left out. Values are
 * third-party text: shown as text only.
 */
export type SkillMd = {
  /** Front-matter values by lower-case key; nested keys by their own name. */
  meta: Record<string, string>;
  /** The Markdown after the front matter. */
  body: string;
};

const unquote = (v: string) => {
  const t = v.trim();
  if (
    t.length >= 2 &&
    ((t.startsWith('"') && t.endsWith('"')) ||
      (t.startsWith("'") && t.endsWith("'")))
  )
    return t.slice(1, -1);
  return t;
};

const indentOf = (line: string) => line.length - line.trimStart().length;

export function splitSkillMd(text: string): SkillMd {
  const src = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const lines = src.split("\n");
  let start = 0;
  while (start < lines.length && !lines[start].trim()) start++;
  if (lines[start]?.trim() !== "---") return { meta: {}, body: src };
  let end = start + 1;
  while (end < lines.length && !/^(---|\.\.\.)\s*$/.test(lines[end])) end++;
  // No closing line: it is not front matter.
  if (end >= lines.length) return { meta: {}, body: src };

  const meta: Record<string, string> = {};
  const head = lines.slice(start + 1, end);
  for (let i = 0; i < head.length; i++) {
    const m = /^(\s*)([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(head[i]);
    if (!m) continue;
    const key = m[2].toLowerCase();
    const raw = m[3];
    if (raw === ">" || raw === "|" || raw === ">-" || raw === "|-") {
      // A block: the lines indented deeper than its key.
      const own = indentOf(head[i]);
      const block: string[] = [];
      while (
        i + 1 < head.length &&
        (!head[i + 1].trim() || indentOf(head[i + 1]) > own)
      ) {
        block.push(head[++i].trim());
      }
      const joined = raw.startsWith(">")
        ? block.filter(Boolean).join(" ")
        : block.join("\n").trim();
      if (joined) meta[key] = joined;
      continue;
    }
    const value = unquote(raw);
    // A key with nothing after it opens a map: its keys are read on their own.
    if (value && !(key in meta)) meta[key] = value;
  }
  return { meta, body: lines.slice(end + 1).join("\n").replace(/^\n+/, "") };
}
