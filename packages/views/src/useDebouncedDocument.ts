import { useCallback, useEffect, useRef, useState } from "react";
import { useLeafServices, type LeafServices } from "./leaf-services";
import type { LeafTabInfo } from "./leaf-types";

/**
 * Debounced leaf-document persistence policy (the `useCanvasPersistence`
 * pattern, ADR-028, reused by ADR-042 §2.4 and the drawing leaf).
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


/**
 * Document-leaf model: the load + mutate glue every stringly-typed document
 * leaf (kanban, calendar) re-implemented identically — a doc state + ref, a
 * load-on-mount that unblocks the UI even when the read fails, and a pure
 * mutation commit that renders immediately and debounces the write.
 *
 * Composes [`useDebouncedDocument`], which owns the persist policy
 * (never save before load, debounce, flush-if-dirty). `read` and `persist`
 * are the leaf's injected seams, so this stays Tauri-free exactly like the
 * policy it builds on — each feature supplies its own invoke pair.
 */
export interface UseDocumentModelOptions<T> {
  tab: LeafTabInfo;
  /** Debounce window in ms (kanban 450, calendar 450). */
  debounceMs?: number;
  /** Read the document (the leaf's invoke). */
  read: () => Promise<T>;
  /** Persist the document (the leaf's invoke). */
  persist: (doc: T) => Promise<void>;
  /** Label for the load-failure log line. */
  label?: string;
}

export function useDocumentModel<T>({
  tab,
  debounceMs = 450,
  read,
  persist,
  label = "document",
}: UseDocumentModelOptions<T>) {
  const [doc, setDoc] = useState<T | null>(null);
  const docRef = useRef<T | null>(null);

  // Latest injected seams, so a reload or unmount flush reads the freshest
  // closures rather than re-arming on identity churn.
  const readRef = useRef(read);
  readRef.current = read;
  const persistRef = useRef(persist);
  persistRef.current = persist;

  // Note: `docRef.current` can be null before the load resolves, so the
  // non-null assertion is the same one both leaves used inline.
  const { isLoaded, markLoaded, saveNow, triggerSave } = useDebouncedDocument<T>({
    tab,
    debounceMs,
    serialize: () => docRef.current as T,
    persist: (d) => persistRef.current(d),
  });

  /**
   * Commit a pure mutation: render the new state immediately, then debounce
   * the write. Reading from the ref keeps the updater free of side effects
   * (safe under StrictMode double-invocation).
   */
  const applyMutation = useCallback(
    (mutate: (doc: T) => T) => {
      const prev = docRef.current;
      if (!prev) return;
      const next = mutate(prev);
      docRef.current = next;
      setDoc(next);
      triggerSave();
    },
    [triggerSave],
  );

  useEffect(() => {
    void (async () => {
      try {
        const loaded = await readRef.current();
        docRef.current = loaded;
        setDoc(loaded);
      } catch (e) {
        console.error(`Failed to load ${label}`, e);
        // Load failure still unblocks the UI (empty doc) — a failed read
        // must not leave the tab stuck on "isLoaded=false".
      }
      markLoaded();
    })();
    // `label` is a primitive, so deps compare by value — a stable
    // "kanban board" literal never re-arms the load.
  }, [tab.path, markLoaded, label]);

  return { doc, isLoaded, applyMutation, saveNow };
}
