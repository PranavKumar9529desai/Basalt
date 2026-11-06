import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { dirname, stemOf } from "@workspace/utils";

// Theme to style the autocomplete popup like Obsidian
export const SUGGESTIONS_THEME = EditorView.baseTheme({
  ".cm-tooltip-autocomplete": {
    backgroundColor: "var(--sat-editor-popover-bg, #1e1e24)", // Match Obsidian dark mode
    border: "1px solid var(--sat-editor-popover-border, #333338)",
    borderRadius: "6px",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.5)",
    padding: "4px",
    fontFamily: "var(--sat-font-sans, system-ui, sans-serif)",
  },
  ".cm-tooltip-autocomplete > ul": {
    maxHeight: "300px",
  },
  ".cm-tooltip-autocomplete > ul > li": {
    padding: "4px 8px !important",
    borderRadius: "4px",
    lineHeight: "1.4",
    color: "var(--sat-editor-popover-text, #e2e8f0)",
    display: "flex",
    flexDirection: "row",
    alignItems: "baseline",
    gap: "8px",
    whiteSpace: "nowrap",
    position: "relative",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--sat-editor-popover-active-bg, #2d2d35) !important",
    color: "var(--sat-editor-popover-active-text, #ffffff) !important",
  },
  ".cm-completionIcon": {
    display: "none !important", // Hide the default Type icon (which displays as a missing glyph box)
  },
  ".cm-completionLabel": {
    fontSize: "var(--sat-type-body)",
    letterSpacing: "var(--sat-type-body-tracking)",
    fontWeight: "500",
    flex: "0 1 auto",
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  ".cm-completionDetail": {
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    color: "var(--sat-editor-popover-muted, #94a3b8)",
    marginTop: "0",
    fontStyle: "normal",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    flex: "0 1 auto",
    minWidth: "0",
    maxWidth: "65%",
  },
  ".cm-completionMatchedText": {
    textDecoration: "none",
    color: "var(--sat-editor-accent, #a78bfa)", // Highlight matching text in purple
  },
});

import type { FetchLinksFn, FetchTagsFn } from "../types";
import type { NoteOutline } from "../preview/outline";

/** Insert a wikilink target, adding `]]` unless closeBrackets already did. */
function applyLinkTarget(
  view: EditorView,
  text: string,
  from: number,
  to: number,
): void {
  const after = view.state.doc.sliceString(to, to + 2);
  const hasClosing = after === "]]";
  const insert = hasClosing ? text : `${text}]]`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length + (hasClosing ? 2 : 0) },
  });
}

export function createSuggestionsPlugin(
  onFetchLinks?: FetchLinksFn,
  onFetchTags?: FetchTagsFn,
  onFetchNoteOutline?: (target: string) => Promise<NoteOutline>,
) {
  return autocompletion({
    activateOnTypingDelay: 100,
    maxRenderedOptions: 50,
    override: [
      async (context: CompletionContext): Promise<CompletionResult | null> => {
        // Link Completion [[...
        const linkMatch = context.matchBefore(/\[\[([^\]]*)/);
        if (linkMatch && linkMatch.text.includes("#") && onFetchNoteOutline) {
          const linkText = linkMatch.text.slice(2);
          const hash = linkText.indexOf("#");
          const target = linkText.slice(0, hash);
          const rawQuery = linkText.slice(hash + 1);
          // The user may type `#^` to reach block ids; the ids themselves are
          // stored without the caret.
          const query = rawQuery.replace(/^\^/, "").toLowerCase();
          const outline = await onFetchNoteOutline(target);
          const matches = (value: string) =>
            value.toLowerCase().includes(query);
          const options: Completion[] = [
            ...outline.headings
              .filter(matches)
              .map((heading) => ({
                label: `#${heading}`,
                detail: "Heading",
                apply: (
                  view: EditorView,
                  _completion: Completion,
                  from: number,
                  to: number,
                ) => applyLinkTarget(view, `${target}#${heading}`, from, to),
              })),
            ...outline.blocks
              .filter(matches)
              .map((block) => ({
                label: `#^${block}`,
                detail: "Block",
                apply: (
                  view: EditorView,
                  _completion: Completion,
                  from: number,
                  to: number,
                ) => applyLinkTarget(view, `${target}#^${block}`, from, to),
              })),
          ];
          return {
            from: linkMatch.from + 2,
            options,
            filter: false,
          };
        }

        if (linkMatch && onFetchLinks) {
          const query = linkMatch.text.slice(2);
          const results = await onFetchLinks(query);

          return {
            from: linkMatch.from + 2, // Start replacing after `[[`
            options: results.map((res) => {
              // Obsidian parity: the label is the name without its extension, and
              // the muted second line is the *folder*, shown only when the entry
              // is nested. A vault-root note therefore renders as one clean line
              // instead of repeating its own filename underneath.
              const folder = dirname(res.path);
              return {
                label: res.type === "folder" ? `Folder · ${res.name}` : stemOf(res.name),
                type: "text",
                  apply: (view, _completion, from, to) => {
                    // If closeBrackets already inserted ]], don't add more —
                    // just replace [from, to) with the name and jump past the existing ]].
                    const after = view.state.doc.sliceString(to, to + 2);
                    const hasClosing = after === "]]";
                    const insert = hasClosing ? res.name : `${res.name}]]`;
                    view.dispatch({
                      changes: { from, to, insert },
                      selection: {
                        anchor: from + insert.length + (hasClosing ? 2 : 0),
                      },
                    });
                  },
                detail: folder || undefined,
              } as Completion;
            }),
            filter: false,
          };
        }

        // Tag Completion #...
        const tagMatch = context.matchBefore(/#([^\s]*)/);
        if (tagMatch && onFetchTags) {
          const line = context.state.doc.lineAt(context.pos);
          // A tag must be at the start of a line or preceded by whitespace (e.g. not in URLs like foo#bar)
          if (
            tagMatch.from > line.from &&
            !/\s/.test(line.text[tagMatch.from - line.from - 1])
          ) {
            return null;
          }
          const beforeCursor = line.text.slice(0, context.pos - line.from);
          // Line-start hashes are Markdown heading syntax (H1-H6), not tags. Avoid
          // starting the async tag provider while the user is typing a heading.
          if (/^\s{0,3}#{1,6}\s*$/.test(beforeCursor)) return null;
          const query = tagMatch.text.slice(1); // skip `#`
          const results = await onFetchTags(query);

          return {
            from: tagMatch.from + 1, // Start replacing after `#`
            options: results.map(
              (res) =>
                ({
                  label: res,
                  type: "keyword",
                  apply: `${res} `,
                }) as Completion,
            ),
            filter: false,
          };
        }

        return null;
      },
    ],
  });
}
