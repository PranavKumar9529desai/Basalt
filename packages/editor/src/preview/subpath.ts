/**
 * Resolve a wiki-link subpath (`#Heading`, `#^block-id`) to a document offset.
 *
 * Pure and window-independent on purpose: link navigation happens once per
 * open, not on the keystroke path. Headings match ATX and setext forms;
 * blocks match a trailing `^id` token (Obsidian's block-id syntax).
 */
import type { EditorState } from "@codemirror/state";
import { isHighlightOnlyUnderline } from "../syntax/setext-guard";

function normalizeHeading(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s+#+\s*$/, "")
    .toLowerCase();
}

export function findSubpathOffset(
  state: EditorState,
  subpath: string,
): number | null {
  const raw = subpath.replace(/^#/, "").trim();
  if (!raw) return null;

  if (raw.startsWith("^")) {
    const id = raw.slice(1).trim();
    if (!id) return null;
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?:^|\\s)\\^${escaped}\\s*$`);
    for (let ln = 1; ln <= state.doc.lines; ln++) {
      const line = state.doc.line(ln);
      if (pattern.test(line.text)) return line.from;
    }
    return null;
  }

  const wanted = normalizeHeading(raw);
  for (let ln = 1; ln <= state.doc.lines; ln++) {
    const line = state.doc.line(ln);
    const atx = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line.text);
    if (atx && normalizeHeading(atx[1]) === wanted) return line.from;
    if (
      ln < state.doc.lines &&
      line.text.trim() &&
      /^\s{0,3}(=+|-+)\s*$/.test(state.doc.line(ln + 1).text) &&
      !isHighlightOnlyUnderline(state.doc.line(ln + 1).text)
    ) {
      if (normalizeHeading(line.text) === wanted) return line.from;
    }
  }
  return null;
}
