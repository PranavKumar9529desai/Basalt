import { EditorState, type Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  bodyStart,
  captureFoldInfo,
  foldEffectsFor,
  type FoldInfo,
} from "@workspace/editor";
/** Serialized markdown leaf view state (scroll/cursor/folds), persisted per file. */
export interface MarkdownTabViewState {
  type: "markdown";
  version?: 2;
  scroll: { top: number; anchorLine: number; anchorOffset: number };
  selection: { anchor: number; head: number };
  folds?: FoldInfo;
  propertiesCollapsed?: boolean;
  mode?: "edit" | "reading";
  sourceMode?: boolean;
}

interface ScrollStateSlot {
  token: number;
  lastTop: number | undefined;
}
const SCROLL_STATE = Symbol("basalt.editorScrollState");

function scrollState(view: EditorView): ScrollStateSlot {
  const slot = view as unknown as Record<symbol, ScrollStateSlot | undefined>;
  return (slot[SCROLL_STATE] ??= { token: 0, lastTop: undefined });
}

function nextScrollToken(view: EditorView): number {
  const state = scrollState(view);
  state.token += 1;
  return state.token;
}

export interface ValidatedMarkdownViewState {
  version: 2;
  scroll: {
    top: number;
    anchorLine: number;
    anchorOffset: number;
  };
  selection: {
    anchor: number;
    head: number;
  };
  folds?: FoldInfo;
  propertiesCollapsed: boolean;
  mode?: "edit" | "reading";
  sourceMode?: boolean;
}

export class EditorViewStateAdapter {
  /**
   * Captures the live editor state into a clean, serializable record.
   * Hides foldedRanges extraction, scrollDOM measurements, and anchor calculations.
   */
  static capture(
    view: EditorView,
    mode: "edit" | "reading" = "edit",
    isSource = false,
    propertiesCollapsed = false,
  ): MarkdownTabViewState {
    const state = view.state;
    const doc = state.doc;
    const scrollTop = view.scrollDOM
      ? Math.max(0, view.scrollDOM.scrollTop)
      : 0;
    scrollState(view).lastTop = scrollTop;

    let anchorLine = 1;
    let anchorOffset = 0;

    if (view.scrollDOM && doc.lines > 0 && scrollTop > 0) {
      try {
        const topBlock = view.lineBlockAtHeight(scrollTop);
        const line = doc.lineAt(
          Math.max(0, Math.min(topBlock.from, doc.length)),
        );
        anchorLine = line.number;
        anchorOffset = Math.max(0, scrollTop - topBlock.top);
      } catch {
        anchorLine = 1;
        anchorOffset = 0;
      }
    }

    const sel = state.selection.main;

    return {
      type: "markdown",
      version: 2,
      scroll: {
        top: scrollTop,
        anchorLine,
        anchorOffset,
      },
      selection: {
        anchor: sel.anchor,
        head: sel.head,
      },
      folds: captureFoldInfo(state),
      propertiesCollapsed,
      mode,
      sourceMode: isSource,
    };
  }

  /**
   * Validates and boundary-clamps all coordinates against document length and line count.
   * Protects against RangeError crashes when files change externally while Basalt was closed.
   */
  static sanitize(doc: Text, raw: unknown): ValidatedMarkdownViewState {
    const docLen = doc.length;
    const numLines = Math.max(1, doc.lines);

    const r = (
      typeof raw === "object" && raw !== null ? raw : {}
    ) as Partial<MarkdownTabViewState>;
    const rawScroll = r.scroll ?? { top: 0, anchorLine: 1, anchorOffset: 0 };
    // Live preview replaces the frontmatter block with the Properties panel,
    // so offset 0 is invisible there. Source mode shows the YAML and keeps its
    // own saved position.
    const start = bodyStart(doc);
    const rawSel = r.selection ?? { anchor: start, head: start };

    let anchor = Math.max(
      0,
      Math.min(
        typeof rawSel.anchor === "number" ? rawSel.anchor : start,
        docLen,
      ),
    );
    let head = Math.max(
      0,
      Math.min(typeof rawSel.head === "number" ? rawSel.head : anchor, docLen),
    );
    if (!r.sourceMode && start > 0 && (anchor < start || head < start)) {
      anchor = start;
      head = start;
    }
    const top = Math.max(
      0,
      typeof rawScroll.top === "number" ? rawScroll.top : 0,
    );
    const anchorLine = Math.max(
      1,
      Math.min(
        typeof rawScroll.anchorLine === "number" ? rawScroll.anchorLine : 1,
        numLines,
      ),
    );
    const anchorOffset = Math.max(
      0,
      typeof rawScroll.anchorOffset === "number" ? rawScroll.anchorOffset : 0,
    );

    let folds: FoldInfo | undefined;
    if (r.folds && r.folds.lines === numLines && Array.isArray(r.folds.folds)) {
      const validFolds = r.folds.folds.filter(
        (f) =>
          typeof f.from === "number" &&
          typeof f.to === "number" &&
          f.from >= 1 &&
          f.to <= numLines &&
          f.from <= f.to,
      );
      if (validFolds.length > 0) {
        folds = { lines: numLines, folds: validFolds };
      }
    }

    return {
      version: 2,
      scroll: { top, anchorLine, anchorOffset },
      selection: { anchor, head },
      folds,
      propertiesCollapsed: r.propertiesCollapsed === true,
      mode: r.mode === "reading" ? "reading" : "edit",
      sourceMode: Boolean(r.sourceMode),
    };
  }

  /**
   * Pre-applies fold effects directly onto the EditorState prior to view attachment.
   * Prevents secondary layout passes and double paints.
   */
  static preapplyFolds(state: EditorState, folds?: FoldInfo): EditorState {
    if (!folds || folds.folds.length === 0) return state;
    const effects = foldEffectsFor(state, folds);
    if (effects.length === 0) return state;
    return state.update({ effects }).state;
  }

  /**
   * Applies a pixel scrollTop synchronously, cancelling any pending
   * dual-anchor verification from a previous tab.
   * Skips touching `scrollDOM.scrollTop` when the last captured/restored
   * position is already `top`, avoiding a forced synchronous layout read
   * immediately after `view.setState()`.
   */
  static restoreScrollTop(view: EditorView, top: number): void {
    if (!view.scrollDOM) return;
    nextScrollToken(view);
    const slot = scrollState(view);
    if (slot.lastTop === top) return;
    // A fresh view is already at scrollTop 0; writing it forces a synchronous
    // layout read right after view.setState() for no visual change.
    if (slot.lastTop === undefined && top === 0) {
      slot.lastTop = 0;
      return;
    }
    view.scrollDOM.scrollTop = top;
    slot.lastTop = top;
  }

  /**
   * Restores scroll position using Dual-Anchor verification.
   * Applies pixel-exact scrollTop first, and re-anchors to line on the next
   * frame if height shifts occurred.
   */
  static restoreScroll(
    view: EditorView,
    scroll: ValidatedMarkdownViewState["scroll"],
  ): void {
    if (!view.scrollDOM) return;

    const token = nextScrollToken(view);
    const slot = scrollState(view);
    if (slot.lastTop !== scroll.top) {
      if (!(slot.lastTop === undefined && scroll.top === 0)) {
        view.scrollDOM.scrollTop = scroll.top;
      }
      slot.lastTop = scroll.top;
    }

    if (
      scroll.top === 0 &&
      scroll.anchorLine <= 1 &&
      scroll.anchorOffset === 0
    ) {
      return;
    }

    requestAnimationFrame(() => {
      if (
        scrollState(view).token !== token ||
        !view.scrollDOM ||
        view.state.doc.lines === 0
      ) {
        return;
      }
      const targetLineNum = Math.max(
        1,
        Math.min(scroll.anchorLine, view.state.doc.lines),
      );
      const targetLine = view.state.doc.line(targetLineNum);
      try {
        const block = view.lineBlockAt(targetLine.from);
        const currentTop = view.scrollDOM.scrollTop;
        const currentOffset = Math.max(0, currentTop - block.top);
        const drift = Math.abs(currentOffset - scroll.anchorOffset);
        if (drift > 24) {
          view.scrollDOM.scrollTop = Math.max(
            0,
            block.top + scroll.anchorOffset,
          );
        }
      } catch {
        // Fallback: keep pixel offset
      }
    });
  }
}

/** Standalone helper for CodeMirror 6 viewstate sanitization and bounds clamping. */
export function sanitizeMarkdownViewState(
  doc: Text,
  raw: unknown,
): ValidatedMarkdownViewState {
  return EditorViewStateAdapter.sanitize(doc, raw);
}
