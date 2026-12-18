import { fuzzyMatch } from "@workspace/utils";
import { serializeTableSource } from "../tables/model";
import type { InsertEntry } from "./types";

/** One ordered array is the single source of truth for every insert surface
 *  (slash menu sections, the derived `Insert ▸` rows). Order inside a
 *  section follows catalogue order; one entry may sit in several sections. */

function heading(level: number): InsertEntry {
  const marker = `${"#".repeat(level)} `;
  return {
    id: `heading-${level}`,
    label: `Heading ${level}`,
    aliases: [`h${level}`, `heading${level}`, "head"],
    icon: `heading-${level}` as InsertEntry["icon"],
    groups: ["basic"],
    hint: "#".repeat(level),
    recipe: () => ({ kind: "block", text: marker, caretOffset: marker.length }),
  };
}

const TABLE_COLS = 8;
const TABLE_MIN_ROWS = 1;
const TABLE_MAX_ROWS = 10;

/** Grid-cell options for the shared table size picker: `NxM` is the matrix
 *  size, N columns by M rows. The first row is the Markdown header row like
 *  any other matrix row - nothing extra is counted. Row-major (rows outer,
 *  columns inner) so cell order matches the visual grid: 8 columns per row. */
export function tableSizeOptions(): { id: string; label: string }[] {
  const options: { id: string; label: string }[] = [];
  for (let rows = TABLE_MIN_ROWS; rows <= TABLE_MAX_ROWS; rows++) {
    for (let cols = 1; cols <= TABLE_COLS; cols++) {
      // The label names both axes: a bare "4 x 2" reads as rows x columns to
      // half its audience. The id keeps the column-major convention.
      const rowWord = rows === 1 ? "row" : "rows";
      const colWord = cols === 1 ? "column" : "columns";
      options.push({
        id: `${cols}x${rows}`,
        label: `${rows} ${rowWord} × ${cols} ${colWord}`,
      });
    }
  }
  return options;
}

/** Markdown for an `NxM` table size via the canonical table serializer. */
export function tableSourceForSize(size: string): string | null {
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match) return null;
  const cols = Number(match[1]);
  const rows = Number(match[2]);
  if (cols < 1 || cols > TABLE_COLS || rows < TABLE_MIN_ROWS || rows > TABLE_MAX_ROWS) {
    return null;
  }
  const emptyRow = () => Array.from({ length: cols }, () => "");
  return serializeTableSource({
    lines: [],
    rows: Array.from({ length: rows }, emptyRow),
    alignments: Array.from({ length: cols }, () => "none" as const),
    colCount: cols,
  });
}

function block(
  id: string,
  label: string,
  aliases: readonly string[],
  icon: InsertEntry["icon"],
  text: string,
  caretOffset: number,
  extra: Partial<InsertEntry> = {},
): InsertEntry {
  return {
    id,
    label,
    aliases,
    icon,
    groups: ["basic"],
    recipe: () => ({ kind: "block", text, caretOffset }),
    ...extra,
  };
}

export const INSERT_CATALOGUE: readonly InsertEntry[] = [
  heading(1),
  heading(2),
  heading(3),
  heading(4),
  heading(5),
  heading(6),
  block("numbered-list", "Numbered list", ["ordered list", "ol", "number"], "list-ordered", "1. ", 3, { hint: "1." }),
  block("bullet-list", "Bullet list", ["unordered list", "ul", "bulleted list"], "list", "- ", 2, { hint: "-" }),
  {
    id: "task-list",
    label: "Task list",
    aliases: ["todo", "checkbox", "checklist", "task"],
    icon: "list-todo",
    groups: ["basic", "common"],
    hint: "- [ ]",
    recipe: () => ({ kind: "block", text: "- [ ] ", caretOffset: 6 }),
  },
  block("code-block", "Code block", ["codeblock", "fence", "snippet"], "code", "```\n\n```", 4, {
    menu: { order: 5, separatorBefore: true }, hint: "```",
  }),
  block("quote", "Quote", ["blockquote"], "quote", "> ", 2, { hint: ">" }),
  block("horizontal-rule", "Divider", ["hr", "horizontal rule", "rule", "separator"], "minus", "---", 3, {
    menu: { order: 4, label: "Horizontal rule" }, hint: "---",
  }),
  {
    id: "link",
    label: "Link",
    aliases: ["wiki link", "wikilink", "internal link", "page link"],
    icon: "link",
    groups: ["basic"],
    recipe: () => ({ kind: "inline", text: "[[", caretOffset: 2, startCompletion: true }),
  },
  block("callout", "Callout", ["note", "admonition"], "note", "> [!note]\n> ", 12, {
    menu: { order: 3 }, hint: "> [!note]",
  }),
  block("math-block", "Math block", ["latex", "equation", "tex", "math"], "sigma", "$$\n\n$$", 3, {
    menu: { order: 6 }, hint: "$$",
  }),
  {
    id: "footnote",
    label: "Footnote",
    aliases: ["fn", "reference", "endnote"],
    icon: "pilcrow",
    groups: ["basic"],
    menu: { order: 1 }, hint: "[^1]",
    recipe: (ctx) => {
      const used = ctx.docText.match(/\[\^(\d+)\]/g) ?? [];
      const next =
        used.reduce((max, ref) => Math.max(max, Number(ref.slice(2, -1))), 0) + 1;
      const reference = `[^${next}]`;
      const separator = ctx.docText.endsWith("\n\n")
        ? ""
        : ctx.docText.endsWith("\n")
          ? "\n"
          : "\n\n";
      const definition = `${separator}[^${next}]: `;
      const end = ctx.docText.length;
      return {
        kind: "changes",
        changes: [
          {
            from: ctx.insertFrom,
            to: ctx.insertTo,
            insert: reference,
            ...(ctx.insertExpect !== undefined ? { expect: ctx.insertExpect } : {}),
          },
          { from: end, to: end, insert: definition },
        ],
        selectionAnchor: end + reference.length + definition.length,
      };
    },
  },
  {
    id: "text",
    label: "Text",
    aliases: ["paragraph", "plain text", "body"],
    icon: "type",
    groups: ["basic"],
    recipe: () => ({ kind: "paragraph" }),
  },
  {
    id: "image",
    label: "Image",
    aliases: ["img", "picture", "photo", "attachment", "embed image"],
    icon: "photo",
    groups: ["common"],
    requires: ["pickImage", "saveImage"],
    recipe: (ctx) =>
      ctx.answer
        ? { kind: "inline", text: `![[${ctx.answer}]]`, caretOffset: ctx.answer.length + 5 }
        : { kind: "inline", text: "", caretOffset: 0 },
  },
  {
    id: "table",
    label: "Table",
    aliases: ["grid", "rich text table", "spreadsheet"],
    icon: "table",
    groups: ["common"],
    menu: { order: 2 }, hint: "| |",
    prompt: {
      surface: "grid",
      title: "Insert a rich text table",
      options: tableSizeOptions(),
      defaultValue: "3x3",
      gridColumns: TABLE_COLS,
    },
    recipe: (ctx) => {
      const text = ctx.answer ? tableSourceForSize(ctx.answer) : null;
      // Caret in the first header cell (after "| ").
      return { kind: "block", text: text ?? "", caretOffset: 2 };
    },
  },
];

export function insertEntry(id: string): InsertEntry | null {
  return INSERT_CATALOGUE.find((entry) => entry.id === id) ?? null;
}

/** Entries carrying context-menu metadata, in menu order. */
export function insertMenuEntries(): readonly InsertEntry[] {
  return INSERT_CATALOGUE.filter((entry) => entry.menu).sort(
    (a, b) => (a.menu!.order - b.menu!.order),
  );
}

export function insertEntriesInGroup(
  group: "basic" | "common",
): readonly InsertEntry[] {
  return INSERT_CATALOGUE.filter((entry) => entry.groups.includes(group));
}

/** Fuzzy search over labels and aliases. Best score across an entry's texts
 *  wins; catalogue order breaks ties. */
export function searchInsertEntries(query: string): readonly InsertEntry[] {
  if (!query.trim()) return INSERT_CATALOGUE;
  const matches = fuzzyMatch([...INSERT_CATALOGUE], query, (entry) => entry.label);
  const byAlias = new Map<InsertEntry, number>();
  for (const entry of INSERT_CATALOGUE) {
    const aliasMatch = fuzzyMatch([...entry.aliases], query, (alias) => alias);
    if (aliasMatch[0]) byAlias.set(entry, aliasMatch[0].score);
  }
  const scored = new Map<InsertEntry, number>();
  for (const match of matches) scored.set(match.item, match.score);
  for (const [entry, score] of byAlias) {
    scored.set(entry, Math.max(scored.get(entry) ?? -Infinity, score));
  }
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1] || INSERT_CATALOGUE.indexOf(a[0]) - INSERT_CATALOGUE.indexOf(b[0]))
    .map(([entry]) => entry);
}
