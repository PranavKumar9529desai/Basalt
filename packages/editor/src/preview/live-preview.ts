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
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { BLOCKQUOTES_THEME } from "./blockquotes";
import { CALLOUTS_THEME } from "./callout-theme";
import { calloutShellClass } from "./callouts";
import { calloutRawField } from "./callout-raw";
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
  setPointerHold,
} from "./pointer-hold";
import {
  compositionExtension,
  compositionField,
  setComposing,
} from "./composition";
import { calloutFoldField } from "./callout-fold";
import { endSpan, startSpan } from "../perf/lens/spans";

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
    let forced = false;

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
      } else if (
        !effect.is(setComposing) &&
        !effect.is(setPointerHold)
      ) {
        // Callout/table raw mode, folds, facet swaps and similar effects
        // change decoration output without touching the tree or the document.
        forced = true;
      }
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
        tr.docChanged ? mapDecorationCache(value, tr.changes) : value,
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
        style,
      });
    }

    return finishSpan(next);
  },

  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.blockDecorations),
    // Replaced spans are atoms for cursor motion: ArrowUp/Down skip a block
    // widget in one step rather than sneaking through hidden positions, and a
    // concealed syntax run has no geometry to land in. Empty while a block is
    // raw (cursor on it), so the caret can still enter to edit.
    EditorView.atomicRanges.of((view) => view.state.field(field).atomicRanges),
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
    state: EditorState;
  }): void {
    if (update.viewportChanged || update.docChanged || update.selectionSet) {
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
      if (
        current &&
        current.mode === mode &&
        sameWindow(current.window, window)
      ) {
        return;
      }
      // Scrolling that stays inside the decorated window must not re-walk the
      // note: the window already carries OVERSCAN_LINES of slack per side.
      if (
        current &&
        current.mode === mode &&
        withinRequestedBand(view.state.doc, current.window, coverage, mode)
      ) {
        return;
      }
      view.dispatch({
        effects: setPreviewWindow.of({ window, coverage, mode }),
      });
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
    if (
      update.state.facet(renderModeFacet) === "source" ||
      update.state.field(compositionField, false) ||
      update.state.field(pointerHoldField, false)
    ) {
      return;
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
    if (syntaxTree(update.state).length >= target) return;
    this.schedule();
  }

  private schedule(): void {
    this.task = scheduleIdle(() => {
      this.task = null;
      if (this.destroyed || this.stalled) return;
      const view = this.view;
      const field = view.state.field(livePreviewField, false);
      if (!field || field.mode === "document") return;
      const target = Math.max(field.window.to, view.viewport.to);
      if (syntaxTree(view.state).length >= target) return;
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

class InlineDecorationsPlugin {
  decorations: DecorationSet = Decoration.none;
  private lastBuild: PreviewDecorationCache | undefined;

  constructor(readonly view: EditorView) {
    this.rebuild();
  }

  update(update: ViewUpdate): void {
    const build = update.state.field(livePreviewField, false);
    if (!build) return;
    const composing = update.state.field(compositionField, false) ?? false;
    const pointerHeld = update.state.field(pointerHoldField, false) ?? false;
    const incomplete =
      syntaxTree(update.state).length < update.view.viewport.to;
    if (composing || pointerHeld || incomplete) {
      this.decorations = this.decorations.map(update.changes);
      this.lastBuild = build;
      return;
    }
    if (build === this.lastBuild && !update.changes.length) return;
    this.rebuild(build, update.view);
    this.lastBuild = build;
  }

  private rebuild(
    build: PreviewDecorationCache | undefined = this.view.state.field(
      livePreviewField,
      false,
    ),
    view: EditorView = this.view,
  ): void {
    if (!build) return;
    const ranges: Range<Decoration>[] = [];
    const segments = view.visibleRanges.length
      ? view.visibleRanges
      : [{ from: build.window.from, to: build.window.to }];
    for (const segment of segments) {
      build.inlineDecorations.between(segment.from, segment.to, (from, to, deco) => {
        ranges.push(deco.range(from, to));
      });
    }
    this.decorations = ranges.length
      ? Decoration.set(ranges, true)
      : Decoration.none;
  }
}

export const inlineDecorations = ViewPlugin.fromClass(InlineDecorationsPlugin, {
  decorations: (plugin) => plugin.decorations,
});

const focusTracking = EditorView.focusChangeEffect.of((_state, focusing) =>
  focusing ? setPreviewFocus.of(true) : setPreviewFocus.of(false),
);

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
  calloutChromePlugin,
];

/** Force a window rebuild for the boot-time WASM parse race: the first parse
 * of a doc may happen before WASM is loaded, so after
 * `initFrontmatterWasm()` resolves, dispatch this once. Background parse
 * catch-up now goes through `ParsePublicationPlugin` instead. */
export function requestPreviewRebuild(view: EditorView): void {
  view.dispatch({ effects: rebuildPreview.of(null) });
}
