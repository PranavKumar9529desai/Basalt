import { useCallback, useMemo, useRef, useState } from "react";

import { stableDocumentFingerprint } from "../document/fingerprint";
import type { LeafAdapter } from "../document/types";
import type { ViewTabInfo } from "../types/index";
import { useDocumentLease } from "./useDocumentLease";

/**
 * Compare-and-swap expectation handed to `persist`: the revision captured at
 * load/last save (`null` = expected absent), compared inside the Rust write
 * under the per-path lock. `force` is the keep-mine resolution.
 */
export interface DocumentCasExpectation {
  expectedRev: string | null | undefined;
  force: boolean;
}

/** A document read together with the disk revision it was read at. */
export interface DocumentWithRev<T> {
  doc: T;
  rev: string | null;
}

export interface UseDocumentModelOptions<T> {
  tab: ViewTabInfo;
  debounceMs: number;
  /** Atomic read-with-revision: the revision seeds the save CAS baseline. */
  readWithRev: () => Promise<DocumentWithRev<T>>;
  persist: (
    doc: T,
    cas: DocumentCasExpectation,
  ) => Promise<string | null | void>;
  label?: string;
  fingerprint?: (doc: T) => string;
}

/**
 * Leaf document model: load with revision, mutate, debounce, CAS-save and
 * unmount-flush through the canonical authority. A failed load produces no
 * lease at all, so an empty document cannot autosave over a real one.
 */
export function useDocumentModel<T>({
  tab,
  debounceMs,
  readWithRev,
  persist,
  label = "document",
  fingerprint,
}: UseDocumentModelOptions<T>) {
  const [doc, setDoc] = useState<T | null>(null);
  const docRef = useRef<T | null>(null);
  const readWithRevRef = useRef(readWithRev);
  readWithRevRef.current = readWithRev;
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const fingerprintRef = useRef(fingerprint);
  fingerprintRef.current = fingerprint;

  const adapter = useMemo<LeafAdapter<T>>(
    () => ({
      serialize: () => docRef.current as T,
      load: async () => {
        try {
          return await readWithRevRef.current();
        } catch (error) {
          console.error(`Failed to load ${label}`, error);
          throw error;
        }
      },
      persist: async (payload, cas) => {
        const result = await persistRef.current(payload, {
          expectedRev: cas.expected,
          force: cas.force,
        });
        // Endpoints without a revision reply keep the expectation.
        return typeof result === "string" || result === null
          ? result
          : cas.expected;
      },
      fingerprint: (payload) => {
        const custom = fingerprintRef.current;
        if (custom) {
          try {
            return custom(payload);
          } catch {
            return stableDocumentFingerprint(payload);
          }
        }
        return stableDocumentFingerprint(payload);
      },
      apply: (loaded) => {
        docRef.current = loaded;
        setDoc(loaded);
        return true;
      },
    }),
    [label],
  );

  const {
    isLoaded,
    hasConflict,
    mutated,
    flush,
    resolveKeepMine,
    resolveReload,
    discard,
  } = useDocumentLease<T>({ tab, debounceMs, adapter });

  const applyMutation = useCallback(
    (mutate: (doc: T) => T) => {
      const prev = docRef.current;
      if (!prev) return;
      const next = mutate(prev);
      docRef.current = next;
      setDoc(next);
      mutated();
    },
    [mutated],
  );

  return {
    doc,
    isLoaded,
    hasConflict,
    applyMutation,
    saveNow: flush,
    discard,
    resolveConflictKeepMine: resolveKeepMine,
    resolveConflictReload: resolveReload,
  };
}
