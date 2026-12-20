import {
  acceptCompletion,
  autocompletion,
  completionStatus,
  selectedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { createIconSvg } from "@workspace/ui/components/icons";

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
  [`${SUGGESTIONS_SCOPE} .cm-wikilink-kind`]: {
    display: "inline-flex",
    alignItems: "center",
    flexShrink: "0",
    color: "var(--sat-text-muted)",
  },
  [`${SUGGESTIONS_SCOPE} .cm-wikilink-kind svg`]: {
    display: "block",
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
import { createWikilinkContinuationProvider } from "../suggestions/continuation-provider";
import type { LinkCompletion } from "../suggestions/link-rows";
import {
  setAcceptTrigger,
  suggestionStateExtensions,
  wikilinkContinuationField,
} from "../suggestions/state";
import { insertMenuExtension } from "../suggestions/slash-menu";
import { insertGateExtensions } from "../insert/engine";
import { insertPlaceholderExtension } from "../insert/placeholder";

// `acceptCompletion` returns false while no tooltip is open, so the binding
// falls through to the editor's own Tab handling (indent, table navigation).
function acceptWithTab(view: EditorView): boolean {
  if (view.composing || view.compositionStarted) return false;
  if (completionStatus(view.state) !== "active") return false;
  const selected = selectedCompletion(view.state) as LinkCompletion | null;
  const continues = selected?.continueOnTab === true;
  if (continues) view.dispatch({ effects: setAcceptTrigger.of("tab") });
  const accepted = acceptCompletion(view);
  if (!accepted) {
    if (continues) view.dispatch({ effects: setAcceptTrigger.of(null) });
    return false;
  }
  if (continues) {
    queueMicrotask(() => {
      if (!view.state.field(wikilinkContinuationField, false)) return;
      if (view.state.readOnly) return;
      startCompletion(view);
    });
  }
  return true;
}

const acceptCompletionKeymap = Prec.highest(
  keymap.of([{ key: "Tab", run: acceptWithTab }]),
);

function linkKindIcon(completion: unknown): Node | null {
  const kind = (completion as LinkCompletion).linkKind;
  if (!kind) return null;
  const span = document.createElement("span");
  span.className = "cm-wikilink-kind";
  span.setAttribute("aria-hidden", "true");
  const glyph = createIconSvg(
    kind === "folder" ? "folder" : kind === "asset" ? "file-code" : "file-text",
    { size: 14, stroke: 2 },
  );
  if (glyph) span.appendChild(glyph);
  return span;
}

export function createSuggestionsPlugin(
  onFetchLinks?: FetchLinksFn,
  onFetchTags?: FetchTagsFn,
  onFetchNoteOutline?: (target: string) => Promise<NoteOutline>,
) {
  const providers: SuggestionProvider[] = [];
  if (onFetchNoteOutline) {
    providers.push(createWikilinkContinuationProvider(onFetchNoteOutline));
    providers.push(createWikilinkSubpathProvider(onFetchNoteOutline));
  }
  if (onFetchLinks) providers.push(createWikilinkTargetProvider(onFetchLinks));
  if (onFetchTags) providers.push(createTagProvider(onFetchTags));

  return [
    SUGGESTIONS_THEME,
    ...suggestionStateExtensions,
    ...insertGateExtensions,
    insertPlaceholderExtension,
    insertMenuExtension,
    suggestionProviders(providers),
    autocompletion({
      activateOnTypingDelay: 100,
      maxRenderedOptions: 50,
      override: [resolveSuggestionResult],
      tooltipClass: () => SUGGESTIONS_TOOLTIP_CLASS,
      icons: false,
      interactionDelay: 0,
      addToOptions: [{ render: linkKindIcon, position: 10 }],
    }),
    acceptCompletionKeymap,
  ];
}
