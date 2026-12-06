import { EditorState, type Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  bodyStart,
  captureFoldInfo,
  foldEffectsFor,
  type FoldInfo,
} from "@workspace/editor";
import type { MarkdownTabViewState } from "../../../tabs/types";

const scrollRestoreTokens = new WeakMap<EditorView, number>();
const SCROLL_MEASURE_KEY = { key: "basalt-scroll-restore" };
const SCROLL_VERIFY_KEY = { key: "basalt-scroll-verify" };

function nextScrollToken(view: EditorView): number {
  const next = (scrollRestoreTokens.get(view) ?? 0) + 1;
  scrollRestoreTokens.set(view, next);
  return next;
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
   * Applies a pixel scrollTop inside CodeMirror's measure cycle so setting
   * `scrollTop` right after `view.setState()` does not force synchronous layout.
   */
  static restoreScrollTop(view: EditorView, top: number): void {
    if (!view.scrollDOM) return;
    const token = nextScrollToken(view);
    if (typeof view.requestMeasure !== "function") {
      view.scrollDOM.scrollTop = top;
      return;
    }
    view.requestMeasure({
      key: SCROLL_MEASURE_KEY,
      read: () => null,
      write: () => {
        if (scrollRestoreTokens.get(view) !== token || !view.scrollDOM) return;
        view.scrollDOM.scrollTop = top;
      },
    });
  }

  /**
   * Restores scroll position using Dual-Anchor verification.
   * Attempts pixel-exact scrollTop first, and re-anchors to line if height shifts occurred.
   */
  static restoreScroll(
    view: EditorView,
    scroll: ValidatedMarkdownViewState["scroll"],
  ): void {
    if (!view.scrollDOM) return;

    const token = nextScrollToken(view);
    if (typeof view.requestMeasure !== "function") {
      view.scrollDOM.scrollTop = scroll.top;
      return;
    }

    // Batched inside CodeMirror's requestMeasure pipeline so scrollTop writes
    // follow view.setState() without forcing synchronous layout.
    view.requestMeasure({
      key: SCROLL_MEASURE_KEY,
      read: () => null,
      write: () => {
        if (scrollRestoreTokens.get(view) !== token || !view.scrollDOM) return;
        view.scrollDOM.scrollTop = scroll.top;

        view.requestMeasure({
          key: SCROLL_VERIFY_KEY,
          read: () => {
            if (
              scrollRestoreTokens.get(view) !== token ||
              !view.scrollDOM ||
              view.state.doc.lines === 0
            ) {
              return null;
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
                return Math.max(0, block.top + scroll.anchorOffset);
              }
            } catch {
              // Fallback: keep pixel offset
            }
            return null;
          },
          write: (adjustedTop) => {
            if (
              adjustedTop === null ||
              scrollRestoreTokens.get(view) !== token ||
              !view.scrollDOM
            ) {
              return;
            }
            view.scrollDOM.scrollTop = adjustedTop;
          },
        });
      },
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
