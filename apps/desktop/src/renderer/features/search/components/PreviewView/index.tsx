//! Search preview pane — displays the matched note content in CodeMirror.
//!
//! Windowed parse keeps the synchronous O(doc) pass bounded around the match
//! line; the LRU cache avoids re-parsing unchanged files.

import { useEffect, useMemo, useRef } from "react";
import { EditorView } from "@codemirror/view";
import type { Highlight, PreviewDeps } from "../../types";
import { cachedPreviewState } from "../../lib/preview/state";
import { windowPreview } from "../../lib/preview/window";
import { buildDecorations, setMatchDeco } from "../../lib/preview/decorations";

interface PreviewViewProps {
  text: string;
  path: string;
  matchLine: number;
  highlights: Highlight[];
  deps: PreviewDeps;
}

export function PreviewView({
  text,
  path,
  matchLine,
  highlights,
  deps,
}: PreviewViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const currentWindowRef = useRef<{
    path: string;
    startLine: number;
    endLine: number;
    text: string;
    isFullDoc: boolean;
  } | null>(null);

  const windowed = useMemo(() => {
    const cur =
      currentWindowRef.current?.path === path
        ? currentWindowRef.current
        : undefined;
    const res = windowPreview(text, matchLine, highlights, cur);
    currentWindowRef.current = {
      path,
      startLine: res.startLine,
      endLine: res.endLine,
      text: res.text,
      isFullDoc: res.isFullDoc,
    };
    return res;
  }, [text, path, matchLine, highlights]);

  const winText = windowed.text;
  const winMatchLine = windowed.matchLine;
  const winHighlights = windowed.highlights;

  /** Content currently installed in `view` — ref compare beats a per-nav
   * `doc.toString()` on large files. */
  const currentTextRef = useRef(winText);
  /** Latest match offset to recenter on; coalesces rapid navigation. */
  const scrollTargetRef = useRef<number>(0);
  /** One pending recenter rAF id at a time. */
  const scrollRafRef = useRef<number>(0);

  useEffect(() => {
    if (!hostRef.current) return;
    const view = new EditorView({
      parent: hostRef.current,
      state: cachedPreviewState(winText, path, deps),
    });
    viewRef.current = view;
    return () => view.destroy();
    // Create the EditorView once; subsequent updates are done via transactions
    // in the effect below so livePreviewPlugin updates incrementally instead of
    // re-instantiating extensions.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one EditorView per preview; rebuilding would drop the incremental transaction path
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    if (currentTextRef.current !== winText) {
      view.setState(cachedPreviewState(winText, path, deps));
      currentTextRef.current = winText;
    }

    const lineNo = Math.max(1, Math.min(winMatchLine, view.state.doc.lines));
    const line = view.state.doc.line(lineNo);
    const firstOffset = winHighlights[0]?.start ?? 0;
    const pos = Math.min(line.from + firstOffset, line.to);
    view.dispatch({
      effects: [
        setMatchDeco.of(
          buildDecorations(view.state.doc, winMatchLine, winHighlights),
        ),
      ],
    });

    // Always recenter on match change, deferred to the next frame so keydown
    // paints instantly and rapid navigation coalesces (the last target wins).
    scrollTargetRef.current = pos;
    if (!scrollRafRef.current) {
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = 0;
        const v = viewRef.current;
        if (v !== view || !v.scrollDOM.isConnected || !v.state.doc.length) return;
        const target = Math.min(scrollTargetRef.current, v.state.doc.length);
        v.requestMeasure({
          read() {
            const block = v.lineBlockAt(target);
            return {
              top: block.top,
              height: block.height,
              viewportH: v.scrollDOM.clientHeight,
            };
          },
          write({ top, height, viewportH }) {
            if (viewportH <= 0) return;
            v.scrollDOM.scrollTop = Math.max(
              0,
              top + height / 2 - viewportH / 2,
            );
          },
        });
      });
    }
    return () => {
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
    };
  }, [winText, path, winMatchLine, winHighlights, deps]);

  return (
    <div className="h-full w-full relative overflow-hidden">
      <div ref={hostRef} className="h-full w-full overflow-hidden" />
    </div>
  );
}
// Re-export public internals for backward-compatible test imports.
export { buildDecorations } from "../../lib/preview/decorations";
export { cachedPreviewState } from "../../lib/preview/state";
export { windowPreview } from "../../lib/preview/window";

