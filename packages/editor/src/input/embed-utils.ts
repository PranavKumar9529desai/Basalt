import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import type { EditorView } from "@codemirror/view";
import type { EmbedField } from "./embed-contract";

// Media classification is shared primitives — the authoritative copies live
// in @workspace/ui (beside extensionOf, which they are always paired with).
// The editor barrel re-exports these names as public API; the implementation
// is single-sourced in ui.
export { classifyMediaExtension, extensionOf } from "@workspace/ui";

export interface EmbedDimensions {
  width?: number;
  height?: number;
  alt?: string;
}

export interface EmbedScanResult extends EmbedDimensions {
  from: number;
  to: number;
  target: string;
}

/** The ONE markdown-image grammar: `![alt](url "title")`, with an optional
 *  size suffix inside the alt (`![alt|300](url)`). Every caller that needs to
 *  dissect an image span matches this instead of restating the pattern. */
export const MARKDOWN_IMAGE_RE =
  /^!\[([\s\S]*?)\]\((\S+?)(?:\s+["']([\s\S]*?)["'])?\)$/;

/** The whole `![[…]]` embed span (greedy so a `]]`-bearing suffix cannot
 *  shorten the match). */
const WIKILINK_EMBED_SPAN_RE = /^!\[\[([\s\S]*)\]\]$/;

const WIKILINK_PREFIX_LEN = 3;
const MARKDOWN_PREFIX_LEN = 2;

/** The fields a `<suffix>` carries: an alias and/or a trailing size segment,
 *  split by the same dimension rule the renderer uses. */
function suffixFields(suffix: string, suffixStart: number): EmbedField[] {
  if (!suffix) return [];
  const dimensions = parseEmbedDimensions(suffix);
  if (dimensions.width === undefined) {
    return [{ id: "alias", from: suffixStart, to: suffixStart + suffix.length }];
  }
  const lastPipe = suffix.lastIndexOf("|");
  const fields: EmbedField[] = [];
  if (lastPipe > 0) {
    fields.push({ id: "alias", from: suffixStart, to: suffixStart + lastPipe });
  }
  fields.push({
    id: "width",
    from: suffixStart + lastPipe + 1,
    to: suffixStart + suffix.length,
  });
  return fields;
}

/**
 * Source segments of one embed span, in document order. Single source of truth
 * for "which characters does Enter/Tab select", shared by every widget's
 * `fields()` and by the raw-mode field cycler.
 *
 * `![[target#sub|alias|300x200]]` → url `target#sub`, alias `alias`, width
 * `300x200`. `![alt|300](url "title")` → alias `alt`, width `300`, url `url`
 * (the title stays outside the url range so pasting a URL cannot destroy it).
 */
export function embedFieldRanges(text: string, base: number): EmbedField[] {
  const wiki = text.match(WIKILINK_EMBED_SPAN_RE);
  if (wiki) {
    const inner = wiki[1];
    const firstPipe = inner.indexOf("|");
    const targetEnd = firstPipe === -1 ? inner.length : firstPipe;
    const fields: EmbedField[] = [];
    if (targetEnd > 0) {
      fields.push({
        id: "url",
        from: base + WIKILINK_PREFIX_LEN,
        to: base + WIKILINK_PREFIX_LEN + targetEnd,
      });
    }
    if (firstPipe !== -1) {
      const suffixStart = base + WIKILINK_PREFIX_LEN + firstPipe + 1;
      fields.push(...suffixFields(inner.slice(firstPipe + 1), suffixStart));
    }
    return fields;
  }

  const markdown = text.match(MARKDOWN_IMAGE_RE);
  if (markdown) {
    const alt = markdown[1];
    const url = markdown[2];
    const altStart = base + MARKDOWN_PREFIX_LEN;
    const fields = suffixFields(alt, altStart);
    const urlFrom = altStart + alt.length + 2; // after `](`
    fields.push({ id: "url", from: urlFrom, to: urlFrom + url.length });
    return fields;
  }

  return [];
}

/**
 * The source segments of the embed a widget stands for. Shared by every
 * widget's `fields()`, so the span-anchored slice happens in one place.
 */
export function embedFieldsFor(
  state: EditorState,
  from?: number,
  to?: number,
): EmbedField[] {
  if (from === undefined || to === undefined || from >= to) return [];
  return embedFieldRanges(state.doc.sliceString(from, to), from);
}

/**
 * Where a field that the syntax does not carry yet would start: typing there
 * appends the segment (`|alias`, `|300`, or the alt text) without a rewrite.
 * Used when Enter/Tab asks for a missing field.
 */
export function embedFieldInsertPos(text: string, base: number): number {
  if (WIKILINK_EMBED_SPAN_RE.test(text)) return base + text.length - 2;
  const alias = embedFieldRanges(text, base).find((field) => field.id === "alias");
  return alias ? alias.to : base + MARKDOWN_PREFIX_LEN;
}

/**
 * Parse dimensions and alt text from an embed suffix or markdown image alt string.
 * Follows Obsidian semantics:
 * - `300` -> width 300
 * - `300x200` -> width 300, height 200
 * - `alt|300` -> alt "alt", width 300
 * - `alt|300x200` -> alt "alt", width 300, height 200
 * - `alt` -> alt "alt"
 */
export function parseEmbedDimensions(raw: string): EmbedDimensions {
  const trimmed = raw.trim();
  if (!trimmed) return {};

  const parseDim = (str: string): { width: number; height?: number } | null => {
    const match = str.match(/^\s*([0-9]+)\s*(?:x\s*([0-9]+)\s*)?$/);
    if (!match) return null;
    const width = parseInt(match[1], 10);
    const height = match[2] ? parseInt(match[2], 10) : undefined;
    return { width, height };
  };

  const lastPipe = trimmed.lastIndexOf("|");
  if (lastPipe !== -1) {
    const dimPart = parseDim(trimmed.slice(lastPipe + 1));
    if (dimPart) {
      const alt = trimmed.slice(0, lastPipe).trim();
      return { ...dimPart, alt: alt || undefined };
    }
  } else {
    const dimPart = parseDim(trimmed);
    if (dimPart) {
      return dimPart;
    }
  }

  return { alt: trimmed };
}

/**
 * Uniformly derive the embed span + normalized target for a `WikiLink` node
 * when it is an embed (`![[target]]`). Returns null when the node isn't an
 * embed (plain `[[Note]]` or no leading `!`). The `!` prefix character is
 * included in `from` so a caller can replace the whole construct. Shared by
 * the live-preview walk (embed chips) and the reading-mode media plugin so
 * their embeds never drift apart.
 */
export function embedTargetFromWikiLink(
  state: EditorState,
  node: SyntaxNodeRef,
): EmbedScanResult | null {
  if (node.name !== "WikiLink") return null;

  const from = node.from;
  const to = node.to;
  if (from < 1 || to < from + 4) return null;
  if (state.doc.sliceString(from - 1, from) !== "!") return null;

  const rawContent = state.doc.sliceString(from + 2, to - 2);
  const firstPipe = rawContent.indexOf("|");
  const targetPart = (firstPipe === -1 ? rawContent : rawContent.slice(0, firstPipe)).trim();
  const target = targetPart.split("#")[0].trim();

  if (!target) return null;

  const dimensions = firstPipe !== -1
    ? parseEmbedDimensions(rawContent.slice(firstPipe + 1))
    : {};

  return { from: from - 1, to, target, ...dimensions };
}

/**
 * The embed source span containing `pos`, from the syntax tree. Used by the
 * keyboard layer to leave source editing (Escape) and to cycle fields while the
 * source is revealed, when no replace widget exists to look up.
 */
export function embedSpanAt(
  state: EditorState,
  pos: number,
): { from: number; to: number } | null {
  const clamped = Math.max(0, Math.min(pos, state.doc.length));
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(clamped, 1);
  while (node) {
    if (node.name === "Image") return { from: node.from, to: node.to };
    if (node.name === "WikiLink") {
      const embed =
        node.from > 0 &&
        state.doc.sliceString(node.from - 1, node.from) === "!";
      return embed ? { from: node.from - 1, to: node.to } : null;
    }
    node = node.parent;
  }
  return null;
}

/**
 * Scan a view's syntax tree for wikilink embeds (`![[target]]`) and yield
 * each as a `{ from, to, target }`. The `!` prefix character is included in
 * the `from` offset so a caller can replace the whole construct.
 */
export function scanEmbedWikiLinks(view: EditorView): EmbedScanResult[] {
  const out: EmbedScanResult[] = [];
  const state = view.state;

  const tree = syntaxTree(state);
  tree.iterate({
    enter(node) {
      const embed = embedTargetFromWikiLink(state, node);
      if (embed) out.push(embed);
    },
  });

  return out;
}
