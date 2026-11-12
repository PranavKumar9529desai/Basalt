/**
 * Note outline for link completion (`[[#Heading]]`, `[[#^block]]`).
 *
 * This is a per-note text scan, deliberately not a vault-wide index: the
 * completion only needs the target note's headings/blocks, and the host
 * already reads that note's text.
 */
import { isHighlightOnlyUnderline } from "../syntax/setext-guard";

export interface NoteOutline {
  headings: string[];
  blocks: string[];
}

export function collectNoteOutline(text: string): NoteOutline {
  const headings: string[] = [];
  const blocks: string[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const atx = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    if (atx) {
      const heading = atx[1].replace(/\s+#+\s*$/, "").trim();
      if (heading) headings.push(heading);
    } else if (
      line.trim() &&
      i + 1 < lines.length &&
      /^\s{0,3}(=+|-+)\s*$/.test(lines[i + 1]) &&
      !isHighlightOnlyUnderline(lines[i + 1])
    ) {
      headings.push(line.trim());
    }
    const block = /(?:^|\s)\^([A-Za-z][A-Za-z0-9-]*)\s*$/.exec(line);
    if (block) blocks.push(block[1]);
  }
  return { headings, blocks };
}
