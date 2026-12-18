import { acceptCompletion, autocompletion } from "@codemirror/autocomplete";
import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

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
import { suggestionProviders, resolveSuggestionResult } from "../suggestions/registry";
import type { SuggestionProvider } from "../suggestions/types";
import {
  createTagProvider,
  createWikilinkSubpathProvider,
  createWikilinkTargetProvider,
} from "../suggestions/providers";
import { insertMenuExtension } from "../suggestions/slash-menu";
import { insertGateExtensions } from "../insert/engine";
import { insertPlaceholderExtension } from "../insert/placeholder";

// `acceptCompletion` returns false while no tooltip is open, so the binding
// falls through to the editor's own Tab handling (indent, table navigation).
const acceptCompletionKeymap = Prec.highest(
  keymap.of([{ key: "Tab", run: acceptCompletion }]),
);

export function createSuggestionsPlugin(
  onFetchLinks?: FetchLinksFn,
  onFetchTags?: FetchTagsFn,
  onFetchNoteOutline?: (target: string) => Promise<NoteOutline>,
) {
  const providers: SuggestionProvider[] = [];
  if (onFetchNoteOutline) {
    providers.push(createWikilinkSubpathProvider(onFetchNoteOutline));
  }
  if (onFetchLinks) providers.push(createWikilinkTargetProvider(onFetchLinks));
  if (onFetchTags) providers.push(createTagProvider(onFetchTags));

  return [
    SUGGESTIONS_THEME,
    ...insertGateExtensions,
    insertPlaceholderExtension,
    insertMenuExtension,
    suggestionProviders(providers),
    autocompletion({
      activateOnTypingDelay: 100,
      maxRenderedOptions: 50,
      override: [resolveSuggestionResult],
    }),
    acceptCompletionKeymap,
  ];
}
