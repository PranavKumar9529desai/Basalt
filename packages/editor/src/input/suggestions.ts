import {
  acceptCompletion,
  autocompletion,
  completionKeymap,
  completionStatus,
  selectedCompletion,
  selectedCompletionIndex,
  setSelectedCompletion,
} from "@codemirror/autocomplete";
import { Prec } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { createIconSvg } from "@workspace/ui/components/icons";
import type { FetchLinksFn, FetchTagsFn } from "../types";
import type { NoteOutline } from "../preview/outline";
import {
  suggestionProviders,
  resolveSuggestionResult,
} from "../suggestions/registry";
import type { SuggestionProvider } from "../suggestions/types";
import {
  createTagProvider,
  createWikilinkSubpathProvider,
  createWikilinkTargetProvider,
} from "../suggestions/providers";
import { createWikilinkContinuationProvider } from "../suggestions/continuation-provider";
import type { LinkCompletion } from "../suggestions/link-rows";
import { wikilinkContextAt } from "../suggestions/link-context";
import { applyLinkAcceptance } from "../suggestions/link-accept";
import {
  clearWikilinkContinuation,
  setAcceptTrigger,
  suggestionStateExtensions,
} from "../suggestions/state";
import { insertMenuExtension } from "../suggestions/slash-menu";
import { insertGateExtensions } from "../insert/engine";
import { insertPlaceholderExtension } from "../insert/placeholder";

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

/** IME composition owns the keystroke: the commit keys decline while a
 *  composition is in flight. */
function isComposing(view: EditorView): boolean {
  return view.composing || view.compositionStarted;
}

function selectedLinkCompletion(view: EditorView): LinkCompletion | null {
  return selectedCompletion(view.state) as LinkCompletion | null;
}

/** Enter commits the current stage and closes; an empty query has no row to
 *  commit, so Enter is swallowed instead of inserting a newline. */
function acceptWithEnter(view: EditorView): boolean {
  if (isComposing(view)) return false;
  if (completionStatus(view.state) !== "active") return false;
  if ((selectedCompletionIndex(view.state) ?? -1) < 0) return true;
  return acceptCompletion(view);
}

/** Shift+Enter links the raw query even when partial matches are shown. */
function createFromRawQuery(view: EditorView): boolean {
  if (isComposing(view)) return false;
  if (completionStatus(view.state) !== "active") return false;
  const link = wikilinkContextAt(view.state, view.state.selection.main.head);
  if (!link || link.stage !== "target") return false;
  const raw = link.query.trim();
  if (!raw) return false;
  return applyLinkAcceptance(view, link, link.targetFrom, link.targetTo, raw, [
    setAcceptTrigger.of(null),
    clearWikilinkContinuation.of(null),
  ]);
}

/** Tab accepts and advances target → subpath → alias. */
function acceptWithTab(view: EditorView): boolean {
  if (isComposing(view)) return false;
  if (completionStatus(view.state) !== "active") return false;
  const selected = selectedLinkCompletion(view);
  if (selected?.stage && !selected.unresolved) {
    view.dispatch({ effects: setAcceptTrigger.of("tab") });
  }
  const accepted = acceptCompletion(view);
  if (!accepted && selected?.stage) {
    view.dispatch({ effects: setAcceptTrigger.of(null) });
  }
  return accepted;
}

/** `#` / `^` accept the highlighted target and advance into the subpath stage. */
function acceptIntoSubpath(
  view: EditorView,
  trigger: "hash" | "block",
): boolean {
  if (isComposing(view)) return false;
  if (completionStatus(view.state) !== "active") return false;
  const selected = selectedLinkCompletion(view);
  if (selected?.stage !== "target" || selected.unresolved) return false;
  const link = wikilinkContextAt(view.state, view.state.selection.main.head);
  if (!link || link.stage !== "target" || link.subpath !== null) return false;
  view.dispatch({ effects: setAcceptTrigger.of(trigger) });
  const accepted = acceptCompletion(view);
  if (!accepted) view.dispatch({ effects: setAcceptTrigger.of(null) });
  return accepted;
}

// Enter/Tab are owned here (not the default completion keymap) so IME
// composition and the empty-query no-selection rule hold for every commit key.
const acceptCompletionKeymap = Prec.highest(
  keymap.of([
    { key: "Enter", run: acceptWithEnter },
    { key: "Shift-Enter", run: createFromRawQuery },
    { key: "Tab", run: acceptWithTab },
    { key: "#", run: (view) => acceptIntoSubpath(view, "hash") },
    { key: "^", run: (view) => acceptIntoSubpath(view, "block") },
    ...completionKeymap.filter(
      (binding) => !("key" in binding) || binding.key !== "Enter",
    ),
  ]),
);

/**
 * An empty query (`[[`, `[[#`, `[[#^`) has no preselected row, so Enter has
 * nothing to commit and the first row becomes active only after an explicit
 * arrow key. Runs after the transaction that opened the tooltip, once per
 * query: an arrow-key selection of row 0 is left alone afterwards.
 */
const noEmptyQueryPreselect = ViewPlugin.fromClass(
  class {
    private clearedFor: string | null = null;

    update(update: ViewUpdate): void {
      if (completionStatus(update.state) !== "active") {
        this.clearedFor = null;
        return;
      }
      if (selectedCompletionIndex(update.state) !== 0) return;
      const link = wikilinkContextAt(
        update.state,
        update.state.selection.main.head,
      );
      if (!link) return;
      const query = link.stage === "target" ? link.query : link.subpathQuery;
      if (query !== "") {
        this.clearedFor = null;
        return;
      }
      const key = `${link.stage}:${link.open}:${link.inner}`;
      if (this.clearedFor === key) return;
      this.clearedFor = key;
      queueMicrotask(() => {
        const view = update.view;
        if (completionStatus(view.state) !== "active") return;
        if (selectedCompletionIndex(view.state) !== 0) return;
        const current = wikilinkContextAt(
          view.state,
          view.state.selection.main.head,
        );
        if (!current) return;
        const currentQuery =
          current.stage === "target" ? current.query : current.subpathQuery;
        if (currentQuery !== "") return;
        view.dispatch({ effects: setSelectedCompletion(-1) });
      });
    }
  },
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
      defaultKeymap: false,
      addToOptions: [{ render: linkKindIcon, position: 10 }],
    }),
    acceptCompletionKeymap,
    noEmptyQueryPreselect,
  ];
}
