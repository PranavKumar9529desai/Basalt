import { acceptCompletion, autocompletion } from "@codemirror/autocomplete";
import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

/** Marker class on the completion tooltip, applied through
 *  `autocompletion({ tooltipClass })`. Every rule below hangs off it, so the
 *  popup's look is owned here instead of competing with CodeMirror's base
 *  theme through `!important`. */
const SUGGESTIONS_TOOLTIP_CLASS = "basalt-suggestions";

/** CodeMirror scopes theme rules under its own generated class, so `.cm-editor`
 *  would mean a nested editor. Naming its two tooltip classes plus our marker
 *  is what raises specificity above its base theme (monospace list, blue
 *  selection) without `!important`. */
const SUGGESTIONS_SCOPE = `.cm-tooltip.cm-tooltip-autocomplete.${SUGGESTIONS_TOOLTIP_CLASS}`;

// The completion popup uses the same surfaces, radius, shadow and type roles
// as the insert and context menus.
export const SUGGESTIONS_THEME = EditorView.baseTheme({
  [SUGGESTIONS_SCOPE]: {
    backgroundColor: "var(--sat-surface-2)",
    color: "var(--sat-text-primary)",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-md)",
    boxShadow: "var(--sat-shadow-lg)",
    padding: "6px",
    fontFamily: "var(--sat-font-sans)",
  },
  [`${SUGGESTIONS_SCOPE} > ul`]: {
    fontFamily: "var(--sat-font-sans)",
    minWidth: "200px",
    maxWidth: "min(420px, 95vw)",
    maxHeight: "300px",
  },
  [`${SUGGESTIONS_SCOPE} > ul > li`]: {
    padding: "4px 8px",
    borderRadius: "var(--sat-radius-sm)",
    lineHeight: "var(--sat-type-leading-tight)",
    fontSize: "var(--sat-type-body)",
    letterSpacing: "var(--sat-type-body-tracking)",
    color: "var(--sat-text-primary)",
    display: "flex",
    flexDirection: "row",
    alignItems: "baseline",
    gap: "8px",
    whiteSpace: "nowrap",
    position: "relative",
  },
  [`${SUGGESTIONS_SCOPE} > ul > li[aria-selected]`]: {
    backgroundColor: "var(--sat-surface-3)",
    color: "var(--sat-text-primary)",
  },
  [`${SUGGESTIONS_SCOPE} .cm-completionIcon`]: {
    display: "none", // The default type icon renders as a missing glyph box.
  },
  [`${SUGGESTIONS_SCOPE} .cm-completionLabel`]: {
    flex: "0 1 auto",
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  [`${SUGGESTIONS_SCOPE} .cm-completionDetail`]: {
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    color: "var(--sat-text-muted)",
    marginTop: "0",
    fontStyle: "normal",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    flex: "0 1 auto",
    minWidth: "0",
    maxWidth: "65%",
  },
  [`${SUGGESTIONS_SCOPE} .cm-completionMatchedText`]: {
    textDecoration: "none",
    fontWeight: "600",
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
      tooltipClass: () => SUGGESTIONS_TOOLTIP_CLASS,
    }),
    acceptCompletionKeymap,
  ];
}
