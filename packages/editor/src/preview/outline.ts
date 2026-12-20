/**
 * Note outline for link completion (`[[#Heading]]`, `[[#^block]]`).
 *
 * The canonical scan lives in the Rust recognizer
 * (`basalt_parser::subpath::scan_outline`, ADR-0145) and reaches the renderer
 * through the WASM seam; this module only maps the result onto the completion
 * shape.
 */
import type { NoteOutlineScanner } from "../types";

export interface NoteOutline {
  headings: string[];
  blocks: string[];
}

/** Heading text from one line; `setext` accepts an underline-less heading line. */
export function headingText(line: string, setext = false): string | null {
  const atx = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
  if (!atx && !setext) return null;
  const text = (atx ? atx[1] : line).replace(/\s+#+\s*$/, "").trim();
  return text || null;
}

/**
 * Completion outline from the host-injected canonical scanner. `scan` is
 * required: without it there is no rule set to fall back to (a local scan
 * would be a second implementation).
 */
export function collectNoteOutline(
  text: string,
  scan: NoteOutlineScanner,
): NoteOutline {
  const outline = scan(text);
  return {
    headings: outline.headings.map((heading) => heading.text),
    blocks: outline.blocks,
  };
}
