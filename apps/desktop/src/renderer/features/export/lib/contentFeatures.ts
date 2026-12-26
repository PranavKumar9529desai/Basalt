/**
 * What a note contains, as far as the export dialog's option gates care.
 *
 * Pure content inspection — no DOM, no store, no IPC — so the dialog's
 * enable/disable rules are testable directly.
 */
import { hasLeadingFrontmatter } from "@workspace/editor/pure";

import type { ContentFeatures } from "../types";

export const EMPTY_CONTENT_FEATURES: ContentFeatures = Object.freeze({
  hasFrontmatter: false,
  hasImages: false,
  hasTables: false,
  hasCodeBlocks: false,
});

/** Detect the features the export dialog gates its options on. */
export function detectFeatures(content: string): ContentFeatures {
  return {
    // CRLF-safe via the shared `@workspace/editor` helper — a CRLF note's
    // frontmatter used to be missed, silently disabling include-properties.
    hasFrontmatter: hasLeadingFrontmatter(content),
    // Markdown image syntax + Obsidian ![[embed]] (ADR-084 real media).
    hasImages: /!\[[^\]]*\]\([^)]+\)|!\[\[[^\]]+\]\]/.test(content),
    hasTables: /^\s*\|.+\|\s*$/m.test(content),
    hasCodeBlocks: /^(```|~~~)/m.test(content),
  };
}
