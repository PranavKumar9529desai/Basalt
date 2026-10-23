import { useEffect, useState } from "react";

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
): ParsedPreviewState<T> {
  const [state, setState] = useState<ParsedPreviewState<T>>({
    value: null,
    error: null,
  });

  useEffect(() => {
    if (rawContent === undefined) return;
    if (rawContent === null || rawContent.trim() === "") {
      setState({ value: null, error: null });
      return;
    }
    let cancelled = false;
    parse(rawContent)
      .then((value) => {
        if (!cancelled) setState({ value, error: null });
      })
      .catch(() => {
        if (!cancelled) setState({ value: null, error: errorMessage });
      });
    return () => {
      cancelled = true;
    };
  }, [rawContent, parse, errorMessage]);

  return state;
}
