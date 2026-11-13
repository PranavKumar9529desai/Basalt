import type { ContainerId } from "./harness";

export type Expected = string | "raw" | "n/a";

export interface MatrixCase {
  /** Stable ledger key + test name. */
  id: string;
  /** Grammar nodes this case exercises (manifest coverage gate). */
  nodes: string[];
  markdown: string;
  expect: Partial<Record<ContainerId, Expected>>;
}

const CM_CONTAINERS: ContainerId[] = [
  "body",
  "reading",
  "heading",
  "list",
  "blockquote",
  "callout",
  "callout-nested",
];
const CELL_CONTAINERS: ContainerId[] = ["table-cell", "table-header"];

/** Inline construct: must render in every container. */
function inline(cmSelector: string, cellSelector: string): Partial<Record<ContainerId, Expected>> {
  const expect: Partial<Record<ContainerId, Expected>> = {};
  for (const id of CM_CONTAINERS) expect[id] = cmSelector;
  for (const id of CELL_CONTAINERS) expect[id] = cellSelector;
  return expect;
}

/** Block construct: paragraph-level containers only. */
function block(cmSelector: string): Partial<Record<ContainerId, Expected>> {
  return {
    body: cmSelector,
    reading: cmSelector,
    blockquote: cmSelector,
    callout: cmSelector,
    "callout-nested": cmSelector,
    heading: "n/a",
    list: "n/a",
    "table-cell": "n/a",
    "table-header": "n/a",
  };
}

export const MATRIX: MatrixCase[] = [
  {
    id: "inline-math",
    nodes: ["InlineMath", "InlineMathMark"],
    markdown: "$x^2$",
    expect: inline(".cm-math-inline", ".cm-math-inline"),
  },
  {
    id: "block-math",
    nodes: ["BlockMath", "BlockMathMark"],
    markdown: "$$x^2$$",
    // A cell is inline-only: display math renders inline there. A heading
    // cannot host a block, so the markers stay literal.
    expect: {
      ...inline(".cm-math-block", ".cm-math-inline"),
      heading: "n/a",
    },
  },
  {
    id: "strong",
    nodes: ["StrongEmphasis"],
    markdown: "**bold**",
    expect: inline(".cm-live-strong", "strong"),
  },
  {
    id: "emphasis",
    nodes: ["Emphasis"],
    markdown: "*em*",
    expect: inline(".cm-live-em", "em"),
  },
  {
    id: "strikethrough",
    nodes: ["Strikethrough"],
    markdown: "~~gone~~",
    expect: inline(".cm-live-strikethrough", "s"),
  },
  {
    id: "highlight",
    nodes: ["Highlight", "HighlightMark"],
    markdown: "==marked==",
    expect: inline(".cm-live-highlight", "mark.cm-highlight"),
  },
  {
    id: "inline-code",
    nodes: ["InlineCode"],
    markdown: "`code`",
    expect: inline(".cm-live-inline-code", "code"),
  },
  {
    id: "wikilink",
    nodes: ["WikiLink", "WikiLinkMark"],
    markdown: "[[Note]]",
    expect: inline(".cm-live-wikilink", ".cm-table-link"),
  },
  {
    id: "embed",
    nodes: ["EmbedMark", "WikiLink"],
    markdown: "![[photo.png]]",
    expect: inline(".cm-embed-media", ".cm-table-media"),
  },
  {
    id: "footnote",
    nodes: ["FootnoteRef", "FootnoteMark"],
    markdown: "claim[^1]",
    expect: inline(".cm-footnote-ref", "sup.cm-footnote-ref"),
  },
  {
    id: "block-id",
    nodes: ["BlockId"],
    markdown: "text ^block-1",
    // Cells keep the literal source; a block id is document structure.
    expect: inline(".cm-block-id", "raw"),
  },
  {
    id: "task",
    nodes: ["Task", "TaskMarker"],
    markdown: "- [x] done",
    // A task list is a block construct; a heading/cell cannot host one.
    expect: {
      ...block(".cm-task-checkbox"),
      list: ".cm-task-checkbox",
    },
  },
  {
    id: "table",
    nodes: ["Table"],
    markdown: "| a | b |\n|---|---|\n| 1 | 2 |",
    // Doubly nested blockquotes never emit a Table node in the Lezer parser;
    // pinned by the dedicated gap test in matrix.test.ts.
    expect: { ...block("table.cm-table-rendered"), "callout-nested": "n/a" },
  },
  {
    id: "mermaid",
    nodes: ["Mermaid"],
    markdown: "```mermaid\ngraph TD\nA-->B\n```",
    expect: block(".cm-mermaid-container"),
  },
  {
    id: "html-block",
    nodes: ["HTMLBlock"],
    markdown: "<div>raw html</div>",
    expect: block(".cm-live-html-block"),
  },
  {
    id: "dql",
    nodes: ["DqlQuery"],
    markdown: "```dql\nTABLE file.name\n```",
    expect: block(".cm-dql-result"),
  },
  {
    id: "tasks-query",
    nodes: ["TasksQuery"],
    markdown: "```tasks\nnot done\n```",
    expect: block(".cm-task-result"),
  },
];
