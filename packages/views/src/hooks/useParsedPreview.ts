import { useEffect, useState } from "react";
import {
  getCachedParsedPreview,
  setCachedParsedPreview,
} from "../lib/preview-cache";
import { emitPreviewEvent } from "../lib/preview-trace";
import type { PreviewVariant } from "../types/preview";

export interface ParsedPreviewState<T> {
  value: T | null;
  error: string | null;
}

/**
 * Turn document text the shell already loaded into a preview model.
 *
 * Kinds whose parser lives in Rust cross IPC here, so the call belongs to a
 * hook rather than a component (CONVENTIONS §4.2). An empty document is not an
 * error: callers render their own empty state.
 *
 * `parse` must be stable (a module-level function), otherwise the effect
 * re-runs on every render.
 */
export function useParsedPreview<T>(
  rawContent: string | null | undefined,
  parse: (content: string) => Promise<T>,
  errorMessage: string,
  trace?: { path: string; viewType: string; variant: PreviewVariant },
): ParsedPreviewState<T> {
  const tracePath = trace?.path;
  const traceViewType = trace?.viewType;
  const traceVariant = trace?.variant;
  const cacheKey =
    tracePath && traceViewType && rawContent !== undefined && rawContent !== null
      ? `${tracePath}\0${traceViewType}\0${rawContent}`
      : null;

  const [state, setState] = useState<ParsedPreviewState<T>>(() => {
    if (cacheKey) {
      const cached = getCachedParsedPreview<T>(cacheKey);
      if (cached !== undefined) return { value: cached, error: null };
    }
    return { value: null, error: null };
  });

  useEffect(() => {
    if (rawContent === undefined || rawContent === null || rawContent.trim() === "") {
      setState((prev) =>
        prev.value === null && prev.error === null
          ? prev
          : { value: null, error: null },
      );
      return;
    }

    if (cacheKey) {
      const cached = getCachedParsedPreview<T>(cacheKey);
      if (cached !== undefined) {
        setState({ value: cached, error: null });
        if (tracePath && traceViewType && traceVariant) {
          emitPreviewEvent({
            stage: "parse",
            path: tracePath,
            viewType: traceViewType,
            variant: traceVariant,
            cached: true,
            bytes: rawContent.length,
          });
          emitPreviewEvent({
            stage: "settled",
            path: tracePath,
            viewType: traceViewType,
            variant: traceVariant,
          });
        }
        return;
      }
    }

    // Reset first: a previous document's model or error must never describe the
    // one being parsed (stale cards flash, stale errors hide a good parse).
    setState((prev) =>
      prev.value === null && prev.error === null
        ? prev
        : { value: null, error: null },
    );
    let cancelled = false;
    const t0 = performance.now();
    parse(rawContent)
      .then((value) => {
        if (!cancelled) {
          if (cacheKey) setCachedParsedPreview(cacheKey, value);
          if (tracePath && traceViewType && traceVariant) {
            emitPreviewEvent({
              stage: "parse",
              path: tracePath,
              viewType: traceViewType,
              variant: traceVariant,
              cached: false,
              durationMs: performance.now() - t0,
              bytes: rawContent.length,
            });
            emitPreviewEvent({
              stage: "settled",
              path: tracePath,
              viewType: traceViewType,
              variant: traceVariant,
            });
          }
          setState({ value, error: null });
        }
      })
      .catch(() => {
        if (!cancelled) {
          if (tracePath && traceViewType && traceVariant) {
            emitPreviewEvent({
              stage: "settled",
              path: tracePath,
              viewType: traceViewType,
              variant: traceVariant,
              reason: "error",
            });
          }
          setState({ value: null, error: errorMessage });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [rawContent, parse, errorMessage, cacheKey, tracePath, traceViewType, traceVariant]);

  return state;
}
