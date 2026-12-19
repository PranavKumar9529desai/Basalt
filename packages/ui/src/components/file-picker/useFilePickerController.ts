import { useCallback, useEffect, useRef, useState } from "react";

import type { PickerControllerState, PickerSource } from "./types";

/** Default owner of picker state; transport is injected through the source. */
export function useFilePickerController(
  source: PickerSource,
  open: boolean,
): PickerControllerState {
  const [query, setQueryState] = useState("");
  const [results, setResults] = useState<PickerControllerState["results"]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const queryRef = useRef(query);
  queryRef.current = query;
  const lastKind = useRef(source.kind);

  const run = useCallback(async (text: string) => {
    const current = ++seq.current;
    setIsLoading(true);
    setError(null);
    try {
      const next = await sourceRef.current.query(text.trim());
      if (current !== seq.current) return;
      setResults(next);
      setIsLoading(false);
    } catch {
      if (current !== seq.current) return;
      setResults([]);
      setIsLoading(false);
      setError("Could not load files.");
    }
  }, []);

  useEffect(() => {
    if (!open) {
      seq.current += 1;
      setQueryState("");
      setResults([]);
      setIsLoading(false);
      setError(null);
      lastKind.current = source.kind;
      return;
    }
    // A filter change re-runs the current query, so typed text keeps its
    // meaning: "cat" + image chip means images matching "cat", not all images.
    const kindChanged = lastKind.current !== source.kind;
    lastKind.current = source.kind;
    void run(kindChanged ? queryRef.current : "");
  }, [open, source.kind, run]);

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value);
      void run(value);
    },
    [run],
  );

  const create = useCallback(async () => false, []);

  return {
    query,
    setQuery,
    results,
    isLoading,
    error,
    create,
    isCreating: false,
    createError: null,
  };
}
