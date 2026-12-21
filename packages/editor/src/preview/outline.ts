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
  /** Heading text in document order. */
  headings: string[];
  /** `Parent#Child` heading path for each entry of `headings` (same order):
   *  the chain of strictly increasing heading levels above it. Absent from
   *  callers that only carry flat heading text. */
  headingPaths?: string[];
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
 * would be a second implementation). The scanner returns heading text already
 * cleaned for link writing, so each nested path component is insertable and
 * components join with one `#`.
 */
export function collectNoteOutline(
  text: string,
  scan: NoteOutlineScanner,
): NoteOutline {
  const outline = scan(text);
  const headings: string[] = [];
  const headingPaths: string[] = [];
  const stack: { text: string; level: number }[] = [];
  for (const heading of outline.headings) {
    while (stack.length > 0 && stack[stack.length - 1].level >= heading.level)
      stack.pop();
    const path = [...stack.map((entry) => entry.text), heading.text].join("#");
    stack.push({ text: heading.text, level: heading.level });
    headings.push(heading.text);
    headingPaths.push(path);
  }
  return { headings, headingPaths, blocks: outline.blocks };
}
