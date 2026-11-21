import { useCallback, useEffect, useRef, useState } from "react";

import type { PickerControllerState, PickerSource } from "./types";

/** Default owner of picker state; transport is injected through the source. */
export function useFilePickerController(
  source: PickerSource,
  open: boolean,
): PickerControllerState {
  const [query, setQueryState] = useState("");
  const [results, setResults] = useState<PickerControllerState["results"]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const seq = useRef(0);
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const run = useCallback(async (text: string) => {
    const current = ++seq.current;
    setIsLoading(true);
    setError(null);
    try {
      const next = await sourceRef.current.query(text.trim());
      if (current !== seq.current) return;
      setResults(next);
      setSelectedIndex(0);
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
      setSelectedIndex(0);
      setIsLoading(false);
      setError(null);
      setCreateError(null);
      setIsCreating(false);
      return;
    }
    void run("");
  }, [open, source.kind, run]);

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value);
      void run(value);
    },
    [run],
  );

  const selectNext = useCallback(() => {
    const total = results.length + 1;
    if (total === 0) return;
    setSelectedIndex((current) => Math.min(current + 1, total - 1));
  }, [results.length]);

  const selectPrev = useCallback(() => {
    setSelectedIndex((current) => Math.max(current - 1, 0));
  }, []);

  const create = useCallback(async () => {
    if (isCreating) return false;
    setCreateError(null);
    setIsCreating(true);
    try {
      const ok = await sourceRef.current.onCreate?.(query.trim());
      if (!ok) setCreateError("Could not create note");
      return ok === true;
    } finally {
      setIsCreating(false);
    }
  }, [isCreating, query]);

  return {
    query,
    setQuery,
    results,
    selectedIndex,
    selectNext,
    selectPrev,
    isLoading,
    error,
    canCreate: false,
    create,
    isCreating,
    createError,
  };
}
