// Callout data — the one table of documented types.
//
// Obsidian aliases a type through CSS (`summary` and `abstract` share a colour
// but keep separate `data-callout` values), so every documented type is a real
// type here: its own class, reusing the base type's tokens. A theme can split
// an alias from its base without touching code.
//
// The glyph is a name in the shared lucide registry; the colour and background
// are the `--sat-callout-*` tokens the card reads. Both are the same table
// `callout-theme.ts` iterates, so a new type is one row.

import type { GlyphName } from "@workspace/ui/components/icons";

export interface CalloutTypeDef {
  glyph: GlyphName;
  /** Accent for the title, icon, and nested edge. */
  color: string;
  /** Card tint; the row paints it, a nested card paints it inset. */
  background: string;
}

export const CALLOUTS: Record<string, CalloutTypeDef> = {
  note: {
    glyph: "pencil",
    color: "var(--sat-callout-note-border)",
    background: "var(--sat-callout-note-bg)",
  },
  abstract: {
    glyph: "clipboard-list",
    color: "var(--sat-callout-abstract-border)",
    background: "var(--sat-callout-abstract-bg)",
  },
  summary: {
    glyph: "clipboard-list",
    color: "var(--sat-callout-abstract-border)",
    background: "var(--sat-callout-abstract-bg)",
  },
  tldr: {
    glyph: "clipboard-list",
    color: "var(--sat-callout-abstract-border)",
    background: "var(--sat-callout-abstract-bg)",
  },
  info: {
    glyph: "info",
    color: "var(--sat-callout-info-border)",
    background: "var(--sat-callout-info-bg)",
  },
  todo: {
    glyph: "circle-check-big",
    color: "var(--sat-callout-todo-border)",
    background: "var(--sat-callout-todo-bg)",
  },
  tip: {
    glyph: "flame",
    color: "var(--sat-callout-tip-border)",
    background: "var(--sat-callout-tip-bg)",
  },
  hint: {
    glyph: "flame",
    color: "var(--sat-callout-tip-border)",
    background: "var(--sat-callout-tip-bg)",
  },
  important: {
    glyph: "flame",
    color: "var(--sat-callout-tip-border)",
    background: "var(--sat-callout-tip-bg)",
  },
  success: {
    glyph: "check",
    color: "var(--sat-callout-success-border)",
    background: "var(--sat-callout-success-bg)",
  },
  check: {
    glyph: "check",
    color: "var(--sat-callout-success-border)",
    background: "var(--sat-callout-success-bg)",
  },
  done: {
    glyph: "check",
    color: "var(--sat-callout-success-border)",
    background: "var(--sat-callout-success-bg)",
  },
  question: {
    glyph: "circle-help",
    color: "var(--sat-callout-question-border)",
    background: "var(--sat-callout-question-bg)",
  },
  help: {
    glyph: "circle-help",
    color: "var(--sat-callout-question-border)",
    background: "var(--sat-callout-question-bg)",
  },
  faq: {
    glyph: "circle-help",
    color: "var(--sat-callout-question-border)",
    background: "var(--sat-callout-question-bg)",
  },
  warning: {
    glyph: "alert-triangle",
    color: "var(--sat-callout-warning-border)",
    background: "var(--sat-callout-warning-bg)",
  },
  caution: {
    glyph: "alert-triangle",
    color: "var(--sat-callout-warning-border)",
    background: "var(--sat-callout-warning-bg)",
  },
  attention: {
    glyph: "alert-triangle",
    color: "var(--sat-callout-warning-border)",
    background: "var(--sat-callout-warning-bg)",
  },
  failure: {
    glyph: "x",
    color: "var(--sat-callout-failure-border)",
    background: "var(--sat-callout-failure-bg)",
  },
  fail: {
    glyph: "x",
    color: "var(--sat-callout-failure-border)",
    background: "var(--sat-callout-failure-bg)",
  },
  missing: {
    glyph: "x",
    color: "var(--sat-callout-failure-border)",
    background: "var(--sat-callout-failure-bg)",
  },
  danger: {
    glyph: "zap",
    color: "var(--sat-callout-danger-border)",
    background: "var(--sat-callout-danger-bg)",
  },
  error: {
    glyph: "zap",
    color: "var(--sat-callout-danger-border)",
    background: "var(--sat-callout-danger-bg)",
  },
  bug: {
    glyph: "bug",
    color: "var(--sat-callout-bug-border)",
    background: "var(--sat-callout-bug-bg)",
  },
  example: {
    glyph: "list",
    color: "var(--sat-callout-example-border)",
    background: "var(--sat-callout-example-bg)",
  },
  quote: {
    glyph: "quote",
    color: "var(--sat-callout-quote-border)",
    background: "var(--sat-callout-quote-bg)",
  },
  cite: {
    glyph: "quote",
    color: "var(--sat-callout-quote-border)",
    background: "var(--sat-callout-quote-bg)",
  },
};

/** Icon and colours for a type; unknown types fall back to `note`. */
export function calloutTypeDef(type: string): CalloutTypeDef {
  return CALLOUTS[type] ?? CALLOUTS.note;
}

/**
 * Obsidian's callout marker: `[!type][+-]`, then a space and the title or the
 * end of the line. The type is everything up to `]` (words and spaces
 * included, so `[!Clean eating]` is a *type*), `+`/`-` sit immediately after
 * `]`, and a title is separated by a space — `[!note]text` is a plain quote.
 */
const CALLOUT_MARKER = String.raw`\[!([^\]]+)\]([+-]?)(?:[ \t]+(.*)|$)`;

/**
 * Header line `> [!type][+-] title`, matched from the blockquote's own `>`
 * marker: the handler and the header widget share this shape.
 */
export const CALLOUT_RE = new RegExp(String.raw`^>[ \t]?${CALLOUT_MARKER}`);

/** The same marker at the start of a blockquote's stripped first line, which
 *  is what the grammar's `endLeaf` sees. */
export const CALLOUT_LEAF_RE = new RegExp(`^${CALLOUT_MARKER}`);

/** Obsidian's `data-callout` value and CSS key: lowercased, spaces to hyphens. */
export function calloutTypeName(type: string): string {
  return type.trim().toLowerCase().replace(/\s+/g, "-");
}

/**
 * The title Obsidian shows when the marker carries none: the type with its
 * hyphens as spaces and the first letter uppercased. Its tokenizer synthesizes
 * this text node from the type (`module-6234`), so `[!Clean eating]` and
 * `[!no-brainrot]` render as "Clean eating" and "No brainrot", not blank.
 */
export function calloutTitleFallback(type: string): string {
  const words = type.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
