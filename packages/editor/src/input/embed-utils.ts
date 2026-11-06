import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNodeRef } from "@lezer/common";
import type { EditorView } from "@codemirror/view";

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
