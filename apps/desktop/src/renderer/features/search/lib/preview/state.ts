//! Preview EditorState construction.
//! Each preview builds a fresh EditorState from the supplied content without a
//! module-global cache, so changed files are always re-parsed and no vault data
//! survives across mounts or vault switches.

import type { Extension } from "@codemirror/state";
import { EditorState } from "@codemirror/state";
import { EditorView, scrollPastEnd } from "@codemirror/view";
import { languages } from "@codemirror/language-data";
import { readingExtensions } from "@workspace/editor";
import { extensionOf, isMarkdownPath } from "@workspace/ui";
import type { PreviewDeps } from "../../types";
import { highlightStyle } from "./theme";
import { matchDecoField } from "./decorations";
import { syntaxHighlighting } from "@codemirror/language";

function languageForPath(path: string, deps: PreviewDeps): Extension {
  if (isMarkdownPath(path)) {
    // The hit path is the source note: relative links and embed ancestors
    // resolve against it, not against whichever note is active elsewhere.
    return readingExtensions({
      ...deps,
      sourcePath: () => path,
      onOpenLink: (link, _options) => deps.onOpenLink(link, path),
    });
  }
  const ext = extensionOf(path);
  const desc = languages.find(
    (l) => l.alias?.includes(ext) || (l.filename?.test(path) ?? false),
  );
  return (desc ? desc.support : []) as Extension;
}

function makeState(text: string, path: string, deps: PreviewDeps): EditorState {
  return EditorState.create({
    doc: text,
    extensions: [
      languageForPath(path, deps),
      syntaxHighlighting(highlightStyle),
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      EditorView.theme(
        {
          "&": { height: "100%", backgroundColor: "transparent" },
          ".cm-content": {
            padding: "12px 14px 16px",
          },
          ".cm-scroller": {
            fontFamily: "var(--sat-font-mono, monospace)",
            fontSize: "var(--sat-type-label)",
            lineHeight: "1.42",
          },
          ".cm-gutters": {
            backgroundColor: "transparent",
            border: "none",
            color: "var(--sat-text-muted)",
          },
          // Active match line: subtle elevated wash, no left border bar.
          ".cm-search-match-line": {
            backgroundColor: "var(--sat-find-match-line)",
            borderRadius: "2px",
          },
          // Query-hit marks: clean translucent accent pill without harsh border collision.
          ".cm-search-match-inline": {
            backgroundColor: "var(--sat-find-match-active)",
            color: "var(--sat-text-primary)",
            fontWeight: "600",
            borderRadius: "3px",
            padding: "0 2px",
          },
          ".cm-live-tag .cm-search-match-inline": {
            backgroundColor: "transparent",
            color: "inherit",
            border: "none",
            padding: "0",
            margin: "0",
            fontWeight: "700",
          },
        },
        { dark: true },
      ),
      scrollPastEnd(),
      matchDecoField,
    ],
  });
}

/**
 * Build a parsed preview state for `text` without retaining a module-global
 * cache across mounts or vaults.
 */
export function cachedPreviewState(
  text: string,
  path: string,
  deps: PreviewDeps,
): EditorState {
  return makeState(text, path, deps);
}
