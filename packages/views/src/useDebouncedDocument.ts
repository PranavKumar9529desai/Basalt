import { useCallback, useEffect, useRef, useState } from "react";
import { useLeafServices, type LeafServices } from "./leaf-services";
import type { LeafTabInfo } from "./leaf-types";

/**
 * Debounced leaf-document persistence policy (the `useCanvasPersistence`
 * pattern, ADR-035, reused by ADR-050 §2.4 and the drawing leaf).
 *
 * One deep module owning the load/dirty/debounce/flush invariants that every
 * document leaf (canvas, kanban, drawing) used to hand-copy:
 *
 * 1. **Never save before the first load resolves** — saves are no-ops until
 *    the leaf calls `markLoaded()`.
 * 2. **Debounced trailing save** — `triggerSave()` coalesces mutations into
 *    one write `debounceMs` after the last one, and marks the tab dirty
 *    immediately (the tab dot must appear on edit, not on save).
 * 3. **Flush on unmount / tab close ONLY if loaded AND dirty** — a clean
 *    tab never touches the disk; an unloaded tab never writes a fallback
 *    document over a real one.
 * 4. **`markTabDirty` toggling matches the write state** — dirty on edit,
 *    clean only after a successful save.
 *
 * The leaf supplies only the two leaf-shaped callbacks: how to read the
 * current document (its refs/state) and how to persist it (its invoke). The
 * policy itself is Tauri-free; `persist` is the injected seam.
 */
export interface UseDebouncedDocumentOptions<T> {
  tab: LeafTabInfo;
  /** Debounce window in ms (canvas 500, kanban 450, drawing 400). */
  debounceMs?: number;
  /** Read the current document at save time — leaf refs, not React state,
   *  so a flush after unmount sees the freshest scene, not a stale render. */
  serialize: () => T;
  /** Persist the document (the leaf's Tauri invoke). */
  persist: (payload: T) => Promise<void>;
}

/** Timer handle type: `number` in DOM libs, `Timeout` under Node types.
 *  Named alias keeps this environment-agnostic (matches the repo's hooks). */
type TimerHandle = ReturnType<typeof setTimeout>;
export function useDebouncedDocument<T>({
  tab,
  debounceMs = 500,
  serialize,
  persist,
}: UseDebouncedDocumentOptions<T>) {
  let services: LeafServices | null = null;
  try {
    services = useLeafServices();
  } catch {
    // Leaf services may be omitted in isolated unit tests
  }
  const servicesRef = useRef(services);
  servicesRef.current = services;

  // The persist/serialize closures capture leaf state that changes identity
  // every render (drawing's viewMode/rawMarkdown in state). Hold the latest
  // in refs so the unmount flush (and every effect keyed on them) reads the
  // freshest closure instead of re-arming on identity churn.
  const serializeRef = useRef(serialize);
  serializeRef.current = serialize;
  const persistRef = useRef(persist);
  persistRef.current = persist;

  const saveTimeoutRef = useRef<TimerHandle | null>(null);
  const isLoadedRef = useRef(false);
  const isDirtyRef = useRef(false);
  const [isLoaded, setIsLoaded] = useState(false);

  /** Save immediately. Guard: never save before the first load resolves. */
  const saveNow = useCallback(async () => {
    if (!isLoadedRef.current) return;
    if (saveTimeoutRef.current !== null) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    try {
      await persistRef.current(serializeRef.current());
      isDirtyRef.current = false;
      servicesRef.current?.markTabDirty(tab.id, false);
    } catch (e) {
      console.error("Failed to save document", e);
    }
  }, [tab.id]);

  /** Mark dirty + queue a trailing save. The tab dot flips immediately. */
  const triggerSave = useCallback(() => {
    if (!isLoadedRef.current) return;
    isDirtyRef.current = true;
    servicesRef.current?.markTabDirty(tab.id, true);

    if (saveTimeoutRef.current !== null) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      void saveNow();
    }, debounceMs);
  }, [saveNow, tab.id, debounceMs]);

  /** Mark the document loaded (leaf calls when its load resolves, success or
   *  fallback). Clears pending dirt — a fresh load must never be written
   *  back over by a debounce left over from the previous document. */
  const markLoaded = useCallback(() => {
    isLoadedRef.current = true;
    isDirtyRef.current = false;
    setIsLoaded(true);
    servicesRef.current?.markTabDirty(tab.id, false);
  }, [tab.id]);

  // Resetting state on tab change blocks saves during the reload window.
  // Declared BEFORE the flush effect so a path change runs flush-then-reset:
  // a dirty previous document is flushed to its own path, then the new path
  // starts unloaded.
  useEffect(() => {
    isLoadedRef.current = false;
    isDirtyRef.current = false;
    setIsLoaded(false);
  }, [tab.path]);

  // Flush pending save on unmount / tab close / path change ONLY if loaded AND dirty
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current !== null) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      if (isLoadedRef.current && isDirtyRef.current) {
        persistRef.current(serializeRef.current()).catch(console.error);
        servicesRef.current?.markTabDirty(tab.id, false);
      }
    };
  }, [tab.id, tab.path]);

  return { isLoaded, markLoaded, saveNow, triggerSave };
}
