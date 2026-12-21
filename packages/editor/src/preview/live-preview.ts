/**
 * Live Preview — window-scoped decoration engine.
 *
 * ## Why a StateField (and not ViewPlugin decorations)
 *
 * CM6 rejects `block: true` / line-spanning replacements supplied by a
 * ViewPlugin ("Block decorations may not be specified via plugins",
 * `@codemirror/view` DocView). Basalt's block widgets are exactly that, so the
 * decoration set stays in a StateField — but the field is *window-scoped*: it
 * never holds document-wide decorations and never walks the document. Obsidian
 * ships the same split (`entry.js:185516-185628`: inline/line decorations in
 * ViewPlugins over `visibleRanges`; block widgets in a StateField gated by a
 * viewport parse check).
 *
 * ## Pipeline invariants
 *
 * 1. The unit of work is a window `{from,to}` = visibleRanges + overscan +
 *    every selection range. `buildPreviewWindow` cannot read outside it.
 * 2. One transaction = one decoration pass over that window. Ordinary edits
 *    map the cached sets; the work is a function of the window, never of note
 *    length. Parse catch-up runs in an idle task after an update and publishes
 *    one transaction, never inside a measure phase or the keystroke path.
 * 3. The viewport is communicated into the field through `setPreviewWindow`
 *    (dispatched by a tiny ViewPlugin after scroll/selection changes), because
 *    a StateField cannot see the view.
 * 4. Whole-document builds exist only for export/print via
 *    `previewBuildModeFacet.of("document")`, never for editing.
 */

import {
  StateEffect,
  StateField,
  type EditorState,
  type Range,
  type Text,
} from "@codemirror/state";
import {
  previewBuildModeFacet,
  renderModeFacet,
  type PreviewBuildMode,
} from "./render-mode";
import { PARSE_BUDGET_MS } from "./collector/constants";
export { previewBuildModeFacet } from "./render-mode";
export {
  cancelSubpathReveal,
  coveringFolds,
  createSubpathRecognizer,
  ensureHostSubpathResolver,
  revealSubpathInView,
  findSubpathResolution,
  resolveSubpathText,
  revealSubpathRange,
  setHostSubpathResolver,
  subpathFlashEffect,
  subpathFlashField,
  subpathFlashTheme,
  subpathResolverFacet,
  SUBPATH_FLASH_MS,
} from "./subpath";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import {
  ensureSyntaxTree,
  foldEffect,
  syntaxTree,
  unfoldEffect,
} from "@codemirror/language";
import { searchPanelOpen, setSearchQuery } from "@codemirror/search";
import { BLOCKQUOTES_THEME } from "./blockquotes";
import { CALLOUTS_THEME } from "./callout-theme";
import { calloutShellClass } from "./callouts";
import {
  calloutRawField,
  clearCalloutRaw,
  setCalloutRaw,
} from "./callout-raw";
import { calloutChromePlugin } from "./callout-chrome";
import { blockShellClassFacet } from "../block-widgets/registry";
import { WIDGET_ERROR_THEME } from "../block-widgets/error-theme";
import { CODE_BLOCKS_THEME } from "./code-blocks";
import { FRONTMATTER_THEME } from "./frontmatter";
import { INLINE_MARKS_THEME } from "./inline-marks";
import { LISTS_THEME } from "./lists";
import { MARK_HIDING_THEME } from "./mark-hiding";
import { EMBED_PREVIEW_THEME } from "./embeds";
import { REMOTE_IMAGE_THEME } from "./remote-image";
import { TABLES_THEME } from "./tables";
import { HR_THEME } from "./collector";
import type { PreviewWindow } from "./collector";
import { buildPreviewWindow } from "./collector";
import {
  WINDOW_HYSTERESIS_LINES,
  OVERSCAN_LINES,
  buildDecorationCache,
  decorationInvalidation,
  isBoundedPreviewWindow,
  mapDecorationCache,
  mapWindow,
  previewDecorationStyle,
  shouldKeepPreviousBuild,
  type PreviewDecorationCache,
} from "./preview-decoration-cache";
export { shouldKeepPreviousBuild } from "./preview-decoration-cache";
import {
  pointerHoldExtension,
  pointerHoldField,
} from "./pointer-hold";
import { compositionExtension, compositionField } from "./composition";
import { calloutFoldField, setCalloutFold } from "./callout-fold";
import { isTreeCompleteFor } from "./reveal-policy";
import { endSpan, startSpan } from "../perf/lens/spans";
import { editSessionField, setEditSession } from "./edit-session";

export const LIVE_PREVIEW_THEME = [
  CODE_BLOCKS_THEME,
  BLOCKQUOTES_THEME,
  CALLOUTS_THEME,
  INLINE_MARKS_THEME,
  MARK_HIDING_THEME,
  LISTS_THEME,
  TABLES_THEME,
  FRONTMATTER_THEME,
  EMBED_PREVIEW_THEME,
  REMOTE_IMAGE_THEME,
  HR_THEME,
  WIDGET_ERROR_THEME,
];

/** Force the next field update to rebuild the window (boot WASM race, leaf
 *  mode switches, pointer hold, focus). */
export const rebuildPreview = StateEffect.define<null>();

/** Tell the field which window to decorate. Dispatched by the window-sync
 *  ViewPlugin, never by user code. */
export const setPreviewWindow = StateEffect.define<{
  window: PreviewWindow;
  /** Visible range plus selection with no overscan: everything the user can
   *  actually see. A truncated rebuild may keep the previous set only while it
   *  still covers this, so keeping never leaves the viewport bare. */
  coverage: PreviewWindow;
  mode: PreviewBuildMode;
}>();

export const setPreviewFocus = StateEffect.define<boolean>();

/** Visible range plus every selection, with no overscan: the region that must
 *  stay decorated. `previewWindowFor` pads this; the scroll band compares
 *  against it, because both the requested and the decorated window carry the
 *  same padding and would otherwise never nest. */
export function coverageRangeFor(view: EditorView): PreviewWindow {
  const doc = view.state.doc;
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const range of view.visibleRanges) {
    from = Math.min(from, range.from);
    to = Math.max(to, range.to);
  }
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    from = 0;
    to = Math.min(doc.length, 2000);
  }
  for (const range of view.state.selection.ranges) {
    from = Math.min(from, range.from);
    to = Math.max(to, range.to);
  }
  return {
    from: Math.max(0, Math.min(from, doc.length)),
    to: Math.max(0, Math.min(to, doc.length)),
  };
}

/**
 * True when `coverage` still sits WINDOW_HYSTERESIS_LINES inside a bounded
 * decorated window, so scrolling needs no new walk. An oversized span is
 * rejected even at the document edges, where there is nothing to decorate.
 */
export function withinRequestedBand(
  doc: Text,
  decorated: PreviewWindow,
  coverage: PreviewWindow,
  mode: PreviewBuildMode = "window",
): boolean {
  if (!isBoundedPreviewWindow(doc, decorated, coverage, mode)) return false;
  const decoratedFrom = doc.lineAt(decorated.from).number;
  const decoratedTo = doc.lineAt(decorated.to).number;
  if (decoratedFrom >= decoratedTo) return false;
  const coverageFrom = doc.lineAt(coverage.from).number;
  const coverageTo = doc.lineAt(coverage.to).number;
  return (
    (decoratedFrom === 1 ||
      coverageFrom >= decoratedFrom + WINDOW_HYSTERESIS_LINES) &&
    (decoratedTo === doc.lines ||
      coverageTo <= decoratedTo - WINDOW_HYSTERESIS_LINES)
  );
}

export function previewWindowFor(
  view: EditorView,
  mode: PreviewBuildMode,
): PreviewWindow {
  const doc = view.state.doc;
  if (mode === "document") return { from: 0, to: doc.length };

  const coverage = coverageRangeFor(view);
  const startLine = Math.max(
    1,
    doc.lineAt(coverage.from).number - OVERSCAN_LINES,
  );
  const endLine = Math.min(
    doc.lines,
    doc.lineAt(coverage.to).number + OVERSCAN_LINES,
  );
  return { from: doc.line(startLine).from, to: doc.line(endLine).to };
}

/**
 * Effects that can change block-level preview decorations without touching the
 * document or the syntax tree. Everything else in `tr.effects` (scroll-into-view
 * from CM itself, the slash latch, composer sessions, suggestion registration,
 * pointer hold, composition) maps instead of rebuilding: a wildcard here
 * turned every such transaction into a full window walk.
 */
function isPreviewInvalidatingEffect(effect: StateEffect<unknown>): boolean {
  return (
    effect.is(setCalloutRaw) ||
    effect.is(clearCalloutRaw) ||
    effect.is(setCalloutFold) ||
    effect.is(setEditSession) ||
    effect.is(foldEffect) ||
    effect.is(unfoldEffect) ||
    effect.is(setSearchQuery) ||
    effect.is(StateEffect.reconfigure) ||
    effect.is(StateEffect.appendConfig)
  );
}

export const livePreviewField = StateField.define<PreviewDecorationCache>({
  // A state can be created without a view (tests, export snapshots), and the
  // viewport is only known after mount. Build the head of the document (or the
  // whole document in "document" mode) so the first paint is never blank; the
  // window-sync plugin replaces it with the real viewport one microtask later.
  create: (state) => {
    const mode = state.facet(previewBuildModeFacet);
    const window: PreviewWindow =
      mode === "document"
        ? { from: 0, to: state.doc.length }
        : { from: 0, to: Math.min(state.doc.length, 4096) };
    return buildDecorationCache(state, window, window, {
      hasFocus: false,
      mode,
    });
  },

  update(value, tr) {
    const startedAt = startSpan();
    const finishSpan = (
      result: PreviewDecorationCache,
    ): PreviewDecorationCache => {
      endSpan("preview-window", startedAt);
      return result;
    };
    // The cached window describes the pre-edit document. Put it in current
    // coordinates before any path rebuilds from it; a fresh viewport effect
    // below still takes precedence.
    let window = tr.docChanged
      ? mapWindow(value.window, tr.changes)
      : value.window;
    let coverage = tr.docChanged
      ? mapWindow(value.coverage, tr.changes)
      : value.coverage;
    let mode = value.mode;
    let hasFocus = value.hasFocus;
    let viewportChanged = false;
    // `Compartment.reconfigure` dispatches a private effect, not
    // `StateEffect.reconfigure`, so the allowlist below cannot see it.
    let forced = tr.reconfigured;

    for (const effect of tr.effects) {
      if (effect.is(setPreviewWindow)) {
        viewportChanged =
          viewportChanged ||
          effect.value.window.from !== window.from ||
          effect.value.window.to !== window.to;
        window = effect.value.window;
        coverage = effect.value.coverage;
        mode = effect.value.mode;
      } else if (effect.is(setPreviewFocus)) {
        hasFocus = effect.value;
      } else if (effect.is(rebuildPreview)) {
        forced = true;
      } else if (isPreviewInvalidatingEffect(effect)) {
        forced = true;
      }
    }

    // `closeSearchPanel` dispatches search's private `togglePanel` effect, so
    // the allowlist misses it; the panel's open state is the observable part.
    if (searchPanelOpen(tr.state) !== searchPanelOpen(tr.startState)) {
      forced = true;
    }

    // IME composition and an active pointer hold map instead of rebuilding:
    // mutating the DOM under the caret causes lost compositions and moving
    // click targets. Effects arriving during the gate are recorded so the
    // rebuild on release uses the latest viewport.
    const composing = tr.state.field(compositionField, false) ?? false;
    const pointerHeld = tr.state.field(pointerHoldField, false) ?? false;
    if (composing || pointerHeld) {
      const mapped = tr.docChanged ? mapDecorationCache(value, tr.changes) : value;
      return finishSpan({
        ...mapped,
        window,
        coverage,
        hasFocus,
        mode,
        rebuilt: false,
        style: previewDecorationStyle(tr.state, mode, hasFocus),
      });
    }

    const style = previewDecorationStyle(tr.state, mode, hasFocus);
    if (
      !forced &&
      decorationInvalidation(value, tr, coverage, style, {
        viewportChanged,
      }) === "map"
    ) {
      return finishSpan(
        tr.docChanged
          ? mapDecorationCache(value, tr.changes)
          : { ...value, rebuilt: false },
      );
    }

    const next = buildDecorationCache(tr.state, window, coverage, {
      hasFocus,
      mode,
    });

    // Parse fall-behind: a truncated build drops every block that straddles
    // its frontier, so publishing it pops a table/diagram out of the page.
    // The previous set stays when nothing was typed and it still covers what
    // the user sees; its `window` stays as-is because the set does not cover
    // the wider request.
    if (shouldKeepPreviousBuild(tr.state.doc, value, next, coverage, tr.docChanged)) {
      return finishSpan({
        ...value,
        hasFocus,
        mode,
        complete: false,
        rebuilt: false,
        style,
      });
    }

    return finishSpan(next);
  },

  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.blockDecorations),
    // Block-tier atoms only. Concealed inline runs are atoms of the inline
    // tier's own provider, so no range is claimed by both.
    EditorView.atomicRanges.of(
      (view) => view.state.field(field).blockAtomicRanges,
    ),
  ],
});

function sameWindow(a: PreviewWindow, b: PreviewWindow): boolean {
  return a.from === b.from && a.to === b.to;
}

/**
 * Feeds the viewport into the field. A StateField cannot read the view, so
 * this plugin computes the window and dispatches `setPreviewWindow` only when
 * it actually changed. The dispatch is deferred to a microtask: CM forbids
 * calling `update()` while an update is in progress, and this plugin's update
 * runs inside one.
 */
class WindowSyncPlugin {
  private scheduled = false;
  private destroyed = false;

  constructor(readonly view: EditorView) {
    this.schedule();
  }

  destroy(): void {
    this.destroyed = true;
  }

  update(update: {
    viewportChanged: boolean;
    docChanged: boolean;
    selectionSet: boolean;
    focusChanged: boolean;
    state: EditorState;
  }): void {
    if (
      update.viewportChanged ||
      update.docChanged ||
      update.selectionSet ||
      update.focusChanged
    ) {
      this.schedule();
    }
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    // After the current update completes: CM forbids dispatch/update while an
    // update is in progress, and plugin updates always run inside one.
    setTimeout(() => {
      this.scheduled = false;
      if (this.destroyed) return;
      const view = this.view;
      const mode = view.state.facet(previewBuildModeFacet);
      const window = previewWindowFor(view, mode);
      const coverage = coverageRangeFor(view);
      const current = view.state.field(livePreviewField, false);
      // A view can mount already focused (or swap state while focused), and
      // then no focus-change event ever fires. Sync the field from the live
      // view so the first caret move reveals immediately instead of needing
      // a blur/focus cycle. A StateField cannot read the view, so this timer
      // is the bridge.
      const effects = [];
      if (current && current.hasFocus !== view.hasFocus) {
        effects.push(setPreviewFocus.of(view.hasFocus));
      }
      if (
        !current ||
        current.mode !== mode ||
        (!sameWindow(current.window, window) &&
          !withinRequestedBand(view.state.doc, current.window, coverage, mode))
      ) {
        effects.push(setPreviewWindow.of({ window, coverage, mode }));
      }
      if (effects.length) view.dispatch({ effects });
    });
  }
}

const windowSync = ViewPlugin.fromClass(WindowSyncPlugin);

interface IdleTask {
  cancel(): void;
}

/** CM's parse worker uses the same two phases: an idle task does the work and
 *  its transaction publishes the result. The fallback in jsdom is a macrotask. */
function scheduleIdle(run: () => void): IdleTask {
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(run, { timeout: 200 });
    return { cancel: () => cancelIdleCallback(handle) };
  }
  const handle = setTimeout(run, 0);
  return { cancel: () => clearTimeout(handle) };
}

/**
 * Parse catch-up publishes state and therefore belongs in its own update
 * cycle, never in a measure phase: CM runs measure write callbacks with the
 * view already marked as updating, so a dispatch there throws. CM's own parse
 * worker can also stop (budget exhausted, tab suspended), and mapping alone
 * would then leave placeholders on screen forever. After a relevant update we
 * schedule a bounded parse in an idle task and dispatch one transaction from
 * that task. A parse with no progress backs off until a document change,
 * viewport change or tree change wakes it again. Composition, pointer hold,
 * source mode and export mode keep their existing semantics.
 */
class ParsePublicationPlugin {
  private destroyed = false;
  private stalled = false;
  /** A deferral gate was active on the previous update. */
  private gated = false;
  private task: IdleTask | null = null;

  constructor(readonly view: EditorView) {}

  destroy(): void {
    this.destroyed = true;
    this.task?.cancel();
    this.task = null;
  }

  update(update: ViewUpdate): void {
    const field = update.state.field(livePreviewField, false);
    if (!field || field.mode === "document") return;
    if (update.state.facet(renderModeFacet) === "source") return;
    const gated =
      (update.state.field(compositionField, false) ?? false) ||
      update.view.composing ||
      (update.state.field(pointerHoldField, false) ?? false);
    if (gated) {
      this.gated = true;
      return;
    }
    // A deferral gate released: whatever progress was missed while the DOM had
    // to stay still is retried now instead of leaving the parse permanently
    // stalled.
    if (this.gated) {
      this.gated = false;
      this.stalled = false;
    }
    if (
      update.docChanged ||
      update.viewportChanged ||
      update.selectionSet ||
      syntaxTree(update.state) !== syntaxTree(update.startState)
    ) {
      this.stalled = false;
    }
    if (this.stalled || this.task) return;
    const target = Math.max(field.window.to, update.view.viewport.to);
    if (isTreeCompleteFor(update.state, target)) return;
    this.schedule();
  }

  private schedule(): void {
    this.task = scheduleIdle(() => {
      this.task = null;
      if (this.destroyed || this.stalled) return;
      const view = this.view;
      // Re-check the gates at run time: composition may have started after the
      // task was scheduled, and dispatching then would mutate the DOM under
      // the IME.
      if (
        view.state.field(compositionField, false) ||
        view.state.field(pointerHoldField, false)
      ) {
        this.gated = true;
        return;
      }
      const field = view.state.field(livePreviewField, false);
      if (!field || field.mode === "document") return;
      const target = Math.max(field.window.to, view.viewport.to);
      if (isTreeCompleteFor(view.state, target)) return;
      const before = syntaxTree(view.state);
      // The transaction commits the advanced language tree and republishes
      // both decoration tiers in one state update.
      ensureSyntaxTree(view.state, target, PARSE_BUDGET_MS);
      view.dispatch({ effects: rebuildPreview.of(null) });
      if (syntaxTree(view.state).length <= before.length) this.stalled = true;
    });
  }
}

const parsePublication = ViewPlugin.fromClass(ParsePublicationPlugin);

/** Visible document window: the union of the view's visible ranges, with the
 *  viewport as fallback before the first measure. Inline decorations need no
 *  overscan — they carry no block geometry. */
function visibleWindowFor(view: EditorView): PreviewWindow {
  const doc = view.state.doc;
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const range of view.visibleRanges) {
    from = Math.min(from, range.from);
    to = Math.max(to, range.to);
  }
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    from = view.viewport.from;
    to = view.viewport.to;
  }
  if (to <= from) {
    from = 0;
    to = Math.min(doc.length, 4096);
  }
  return {
    from: Math.max(0, Math.min(from, doc.length)),
    to: Math.max(0, Math.min(to, doc.length)),
  };
}

/** Replaced spans that are atoms for cursor motion: widget-less concealments.
 *  Block-widget atoms belong to the block tier, so the two providers stay
 *  disjoint. */
function inlineAtomics(
  atomic: DecorationSet,
  segments: readonly PreviewWindow[],
): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  atomic.between(0, 1e9, (from, to, deco) => {
    if (deco.spec.widget !== undefined) return;
    if (
      segments.length > 0 &&
      !segments.some((segment) => from <= segment.to && to >= segment.from)
    ) {
      return;
    }
    ranges.push(deco.range(from, to));
  });
  return ranges.length ? Decoration.set(ranges, true) : Decoration.none;
}

/**
 * Tier 1 (InlineRevealPlugin) — owns inline marks, line classes, delimiter
 * hides and inline atomic ranges.
 *
 * It rebuilds directly over `view.visibleRanges` with the live
 * `view.hasFocus`, on selection/document/viewport/tree/focus/reveal changes.
 * Mapping happens strictly while composing, while the pointer is held, or
 * while the parse does not cover the viewport: those are the only states where
 * mutating DOM under the interaction or trusting a partial tree is worse than
 * a stale decoration.
 *
 * The one fused windowed walk stays the cost model: when the block tier has
 * already walked this transaction, this tier reuses that inline slice sliced
 * to the viewport instead of walking twice. When the block tier mapped, this
 * tier is the walk that sees the new selection and focus.
 */
class InlineRevealPlugin {
  decorations: DecorationSet = Decoration.none;
  atomicRanges: DecorationSet = Decoration.none;
  /** A gated update happened; reconcile as soon as the gate releases. */
  private pendingReconcile = false;
  /** Explicit focus signal from `setPreviewFocus` (the state-level mirror).
   *  Honored until the DOM focus state changes; in the app both agree. */
  private explicitFocus: boolean | undefined;

  constructor(readonly view: EditorView) {
    this.reconcile(
      view.state.field(livePreviewField, false),
      visibleWindowFor(view),
    );
  }

  update(update: ViewUpdate): void {
    const field = update.state.field(livePreviewField, false);
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(setPreviewFocus)) this.explicitFocus = effect.value;
      }
    }
    if (update.focusChanged) this.explicitFocus = undefined;
    const hasFocus = this.explicitFocus ?? update.view.hasFocus;

    const composing =
      (update.state.field(compositionField, false) ?? false) ||
      update.view.composing;
    const pointerHeld = update.state.field(pointerHoldField, false) ?? false;
    const window = visibleWindowFor(update.view);
    // The inline tier only needs the tree to cover what it renders: the
    // visible window. Overscan belongs to the block tier's window; waiting on
    // it here would map (and leave stale marks) while the visible text is
    // fully parsed.
    if (
      composing ||
      pointerHeld ||
      !isTreeCompleteFor(update.state, window.to)
    ) {
      this.decorations = this.decorations.map(update.changes);
      this.atomicRanges = this.atomicRanges.map(update.changes);
      this.pendingReconcile = true;
      return;
    }

    const treeChanged =
      syntaxTree(update.state) !== syntaxTree(update.startState);
    const revealEffect = update.transactions.some(
      (tr) =>
        // `Compartment.reconfigure` and search's `togglePanel` are private
        // effects: the transaction flags are the only observable signal.
        tr.reconfigured ||
        tr.effects.some(
          (effect) =>
            isPreviewInvalidatingEffect(effect) ||
            effect.is(rebuildPreview) ||
            // Focus and window effects carry state the inline tier reads even
            // when the DOM event flags (`focusChanged`, `viewportChanged`) did
            // not fire in this transaction.
            effect.is(setPreviewFocus) ||
            effect.is(setPreviewWindow),
        ),
    );
    if (
      !this.pendingReconcile &&
      !update.selectionSet &&
      !update.docChanged &&
      !update.viewportChanged &&
      !treeChanged &&
      !update.focusChanged &&
      !revealEffect &&
      // The find panel's open state changes what `isRevealed` sees through
      // search matches, without a document or selection change.
      searchPanelOpen(update.state) === searchPanelOpen(update.startState)
    ) {
      return;
    }

    this.pendingReconcile = false;
    this.reconcile(field, window, hasFocus);
  }

  private reconcile(
    field: PreviewDecorationCache | undefined,
    visible: PreviewWindow,
    hasFocus = this.explicitFocus ?? this.view.hasFocus,
  ): void {
    if (
      field?.rebuilt &&
      field.hasFocus === hasFocus &&
      field.window.from <= visible.from &&
      field.window.to >= visible.to
    ) {
      this.project(field);
    } else {
      this.rebuild(visible, hasFocus);
    }
  }

  /** Re-slice an inline set the fused walk just produced for this state. */
  private project(field: PreviewDecorationCache): void {
    const segments = this.segmentsFor(field);
    const ranges: Range<Decoration>[] = [];
    for (const segment of segments) {
      field.inlineDecorations.between(
        segment.from,
        segment.to,
        (from, to, deco) => {
          ranges.push(deco.range(from, to));
        },
      );
    }
    this.decorations = ranges.length
      ? Decoration.set(ranges, true)
      : Decoration.none;
    this.atomicRanges = inlineAtomics(field.atomicRanges, segments);
  }

  private rebuild(window: PreviewWindow, hasFocus: boolean): void {
    // Inline tier: no block-widget probing/construction, no block output. The
    // block tier already built (or mapped) the widget set; this walk only
    // re-derives the marks, concealments and inline atoms the viewport shows.
    const build = buildPreviewWindow(this.view.state, window, {
      hasFocus,
      mode: this.view.state.facet(previewBuildModeFacet),
      tier: "inline",
    });
    this.decorations = build.inlineDecorations;
    this.atomicRanges = inlineAtomics(build.atomicRanges, [window]);
  }

  private segmentsFor(field: PreviewDecorationCache): readonly PreviewWindow[] {
    return this.view.visibleRanges.length
      ? this.view.visibleRanges
      : [{ from: field.window.from, to: field.window.to }];
  }
}

export const inlineDecorations = ViewPlugin.fromClass(InlineRevealPlugin, {
  decorations: (plugin) => plugin.decorations,
  provide: (plugin) =>
    EditorView.atomicRanges.of(
      (view) => view.plugin(plugin)?.atomicRanges ?? Decoration.none,
    ),
});

const focusTracking = [
  EditorView.focusChangeEffect.of((_state, focusing) =>
    setPreviewFocus.of(focusing),
  ),
  EditorView.focusChangeEffect.of((_state, focusing) =>
    focusing ? null : setEditSession.of(null),
  ),
];

export const livePreviewPlugin = [
  livePreviewField,
  windowSync,
  parsePublication,
  inlineDecorations,
  focusTracking,
  ...pointerHoldExtension,
  ...compositionExtension,
  calloutFoldField,
  blockShellClassFacet.of(calloutShellClass),
  calloutRawField,
  editSessionField,
  calloutChromePlugin,
];

/** Force a window rebuild for the boot-time WASM parse race: the first parse
 * of a doc may happen before WASM is loaded, so after
 * `initFrontmatterWasm()` resolves, dispatch this once. Background parse
 * catch-up now goes through `ParsePublicationPlugin` instead. */
export function requestPreviewRebuild(view: EditorView): void {
  view.dispatch({ effects: rebuildPreview.of(null) });
}
