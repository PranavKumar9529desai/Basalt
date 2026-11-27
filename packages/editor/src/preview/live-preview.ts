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
 * 2. One transaction = one decoration pass over that window. There is no idle
 *    scheduler and no document-size threshold; a doc change rebuilds the
 *    window, everything else is a no-op.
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
  type PreviewBuildMode,
} from "./render-mode";
export { previewBuildModeFacet } from "./render-mode";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { BLOCKQUOTES_THEME } from "./blockquotes";
import { CALLOUTS_THEME } from "./callout-theme";
import { calloutShellClass } from "./callouts";
import { calloutRawField } from "./callout-raw";
import { calloutChromePlugin } from "./callout-chrome";
import { blockShellClassFacet } from "../block-widgets/registry";
import { CODE_BLOCKS_THEME } from "./code-blocks";
import { FRONTMATTER_THEME } from "./frontmatter";
import { INLINE_MARKS_THEME } from "./inline-marks";
import { LISTS_THEME } from "./lists";
import { MARK_HIDING_THEME } from "./mark-hiding";
import { EMBED_PREVIEW_THEME } from "./embeds";
import { REMOTE_IMAGE_THEME } from "./remote-image";
import { TABLES_THEME } from "./tables";
import { buildPreviewWindow, HR_THEME } from "./collector";
import type { PreviewBuild } from "./collector";
import type { PreviewWindow } from "./collector";
import { pointerHoldExtension, pointerHoldField } from "./pointer-hold";
import { compositionExtension, compositionField } from "./composition";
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

/** Lines rendered beyond the viewport on each side, so a small scroll or a
 *  one-line edit does not rebuild the world. */
const OVERSCAN_LINES = 30;

/** Scroll slack, in lines, that a decorated window absorbs without asking for
 *  a new one. The window is already ±OVERSCAN_LINES around the viewport, so
 *  ordinary scrolling stays inside it; only crossing this band re-walks. */
const WINDOW_HYSTERESIS_LINES = 15;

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
 * True when `coverage` still sits WINDOW_HYSTERESIS_LINES inside the decorated
 * window, so scrolling needs no new walk. Document edges count as satisfied —
 * there is nothing beyond them to decorate.
 */
export function withinRequestedBand(
  doc: Text,
  decorated: PreviewWindow,
  coverage: PreviewWindow,
): boolean {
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

export const livePreviewField = StateField.define<PreviewBuild>({
  // A state can be created without a view (tests, export snapshots), and the
  // viewport is only known after mount. Build the head of the document (or the
  // whole document in "document" mode) so the first paint is never blank; the
  // window-sync plugin replaces it with the real viewport one microtask later.
  create: (state) => {
    const mode = state.facet(previewBuildModeFacet);
    return buildPreviewWindow(
      state,
      mode === "document"
        ? { from: 0, to: state.doc.length }
        : { from: 0, to: Math.min(state.doc.length, 4096) },
      { hasFocus: false, mode },
    );
  },

  update(value, tr) {
    const startedAt = startSpan();
    const finishSpan = (result: PreviewBuild): PreviewBuild => {
      endSpan("preview-window", startedAt);
      return result;
    };
    let window = value.window;
    let mode = value.mode;
    let hasFocus = value.hasFocus;
    let windowChanged = false;
    let forced = false;
    /** What the user can see, when this transaction carried a viewport. */
    let coverage: PreviewWindow | null = null;

    for (const effect of tr.effects) {
      if (effect.is(setPreviewWindow)) {
        windowChanged =
          windowChanged ||
          effect.value.window.from !== window.from ||
          effect.value.window.to !== window.to;
        window = effect.value.window;
        coverage = effect.value.coverage;
        mode = effect.value.mode;
      } else if (effect.is(setPreviewFocus)) {
        hasFocus = effect.value;
      } else if (effect.is(rebuildPreview)) {
        forced = true;
      }
    }

    // Background parse growth (the CM language worker) replaces the syntax
    // tree without a doc change; that is what re-decorates a large note after
    // the budgeted first parse — the job the deleted idle scheduler did.
    const treeGrew = syntaxTree(tr.state) !== syntaxTree(tr.startState);
    const pointerHoldChanged =
      tr.startState.field(pointerHoldField, false) !==
      tr.state.field(pointerHoldField, false);

    // IME composition and an active pointer hold must not rebuild: mutating
    // the DOM under the IME/caret causes lost compositions and moving click
    // targets. Keep every range position-valid by mapping instead.
    const composing = tr.state.field(compositionField, false) ?? false;
    const pointerHeld = tr.state.field(pointerHoldField, false) ?? false;
    if (composing || pointerHeld) {
      const mapped = tr.docChanged ? mapPreviewBuild(value, tr.changes) : value;
      // Effects that arrived during the gate are not lost: the window/focus
      // are recorded so the rebuild on release uses the latest viewport.
      if (
        mapped.window.from === window.from &&
        mapped.window.to === window.to &&
        mapped.hasFocus === hasFocus &&
        mapped.mode === mode
      ) {
        return finishSpan(mapped);
      }
      return finishSpan({ ...mapped, window, hasFocus, mode });
    }

    if (
      !tr.docChanged &&
      tr.selection === undefined &&
      tr.effects.length === 0 &&
      !windowChanged &&
      !treeGrew &&
      !pointerHoldChanged &&
      !forced
    ) {
      return finishSpan(value);
    }

    const next = buildPreviewWindow(tr.state, window, {
      hasFocus,
      mode,
    });

    // Parse fall-behind: a truncated build drops every block that straddles
    // its frontier (range-collector clamps at the parse limit), so publishing
    // it pops a table/diagram out of the page mid-scroll. Keep the previous set
    // — its positions are valid because nothing was typed — whenever it still
    // covers everything the user can see. Its `window` stays as-is: the set
    // does not cover the wider request, so the field must not claim it does.
    if (
      shouldKeepPreviousBuild(value, next, coverage ?? window, tr.docChanged)
    ) {
      return finishSpan({
        ...value,
        hasFocus,
        mode,
        complete: false,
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

/** Map every range in a build through a change set (composing/pointer hold). */
function mapPreviewBuild(
  value: PreviewBuild,
  changes: import("@codemirror/state").ChangeDesc,
): PreviewBuild {
  return {
    ...value,
    decorations: value.decorations.map(changes),
    inlineDecorations: value.inlineDecorations.map(changes),
    blockDecorations: value.blockDecorations.map(changes),
    atomicRanges: value.atomicRanges.map(changes),
    codeBlockRanges: value.codeBlockRanges.map((range) => ({
      from: changes.mapPos(range.from, -1),
      to: changes.mapPos(range.to, 1),
    })),
    window: {
      from: changes.mapPos(value.window.from, -1),
      to: changes.mapPos(value.window.to, 1),
    },
  };
}

function sameWindow(a: PreviewWindow, b: PreviewWindow): boolean {
  return a.from === b.from && a.to === b.to;
}

/**
 * Whether a truncated rebuild may be discarded in favour of the current set.
 *
 * Keeping is safe only when nothing was typed (a doc change needs fresh
 * content), when the current set still covers `required` — the visible range
 * plus selection, so the viewport is never left bare — and while the
 * previous keep flag is clear, so `ensureSyntaxTree` is asked again on the
 * next transaction instead of stalling on an idle parse.
 */
export function shouldKeepPreviousBuild(
  value: PreviewBuild,
  next: PreviewBuild,
  required: PreviewWindow,
  docChanged: boolean,
): boolean {
  return (
    !next.complete &&
    !docChanged &&
    value.complete &&
    value.mode === next.mode &&
    value.window.from <= required.from &&
    value.window.to >= required.to
  );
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
        withinRequestedBand(view.state.doc, current.window, coverage)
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

class InlineDecorationsPlugin {
  decorations: DecorationSet = Decoration.none;
  private lastBuild: PreviewBuild | undefined;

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
    if (
      update.selectionSet &&
      !update.docChanged &&
      !update.viewportChanged &&
      update.transactions.every((tr) => tr.effects.length === 0)
    ) {
      this.lastBuild = build;
      return;
    }
    if (build === this.lastBuild && !update.changes.length) return;
    this.rebuild(build, update.view);
    this.lastBuild = build;
  }

  private rebuild(
    build: PreviewBuild | undefined = this.view.state.field(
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
  inlineDecorations,
  focusTracking,
  ...pointerHoldExtension,
  ...compositionExtension,
  calloutFoldField,
  blockShellClassFacet.of(calloutShellClass),
  calloutRawField,
  calloutChromePlugin,
];

/** Force a synchronous window rebuild — the one sanctioned catch-up for the
 * boot-time WASM parse race (a transport concern, not the keystroke path):
 * the first parse of a doc may happen before WASM is loaded, so after
 * `initFrontmatterWasm()` resolves, dispatch this once. */
export function requestPreviewRebuild(view: EditorView): void {
  view.dispatch({ effects: rebuildPreview.of(null) });
}
