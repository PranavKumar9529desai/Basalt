import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DocumentLease,
  DocumentRev,
  LeafAdapter,
} from "../document/types";
import type { ViewTabInfo } from "../types/index";
import {
  readViewServices,
  useDocumentAuthority,
  useExternalSource,
} from "./authorityContext";

export interface UseDocumentLeaseOptions<T> {
  tab: ViewTabInfo;
  /** Debounce window for autosaves (canvas 500, kanban 450, drawing 400). */
  debounceMs?: number;
  /** Leaf adapter: the leaf owns document shape and state application. */
  adapter: LeafAdapter<T>;
}

/** Latest-adapter bridge: callbacks stay current without re-acquiring. */
export interface DocumentLeaseHandle {
  isLoaded: boolean;
  hasConflict: boolean;
  mutated(): void;
  flush(): Promise<void>;
  resolveKeepMine(): Promise<void>;
  resolveReload(): Promise<void>;
  /** Re-seed the shared baseline from verified in-memory state. */
  rebase(doc: unknown, rev?: DocumentRev): void;
  revision(): DocumentRev;
  discard(): void;
}

/**
 * Mount a leaf document as a lease on the canonical authority: one load with
 * revision, one shared baseline, one external subscription, CAS saves and an
 * unmount flush. Complex leaves (canvas, drawing) keep their own state and
 * supply the adapter; simple documents use `useDocumentModel`.
 */
export function useDocumentLease<T>({
  tab,
  debounceMs = 500,
  adapter,
}: UseDocumentLeaseOptions<T>): DocumentLeaseHandle {
  const services = readViewServices();
  const servicesRef = useRef(services);
  servicesRef.current = services;
  const authority = useDocumentAuthority(services);
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;
  const leaseRef = useRef<DocumentLease | null>(null);
  /** False after the path effect's cleanup: no state updates from late I/O. */
  const activeRef = useRef(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);

  useExternalSource(authority, services);

  const wrappedRef = useRef<LeafAdapter<T> | null>(null);
  if (!wrappedRef.current) {
    wrappedRef.current = {
      serialize: () => adapterRef.current.serialize(),
      load: () => adapterRef.current.load(),
      persist: (doc, cas) => adapterRef.current.persist(doc, cas),
      fingerprint: (doc) => adapterRef.current.fingerprint(doc),
      apply: (doc, rev) => adapterRef.current.apply(doc, rev),
      onConflict: (state) => {
        if (!activeRef.current) return;
        setHasConflict(state !== null);
        adapterRef.current.onConflict?.(state);
      },
      onStateChange: (state) => {
        if (!activeRef.current) return;
        servicesRef.current?.markTabDirty(tab.id, state !== "clean");
        setHasConflict(state === "conflict" || state === "deleted");
        adapterRef.current.onStateChange?.(state);
      },
    };
  }

  useEffect(() => {
    let cancelled = false;
    activeRef.current = true;
    const wrapped = wrappedRef.current as LeafAdapter<T>;
    setIsLoaded(false);
    setHasConflict(false);
    void (async () => {
      try {
        const loaded = await wrapped.load();
        if (cancelled) return;
        const lease = authority.acquire(tab.path, tab.id, wrapped, loaded, {
          debounceMs,
        });
        leaseRef.current = lease;
        setIsLoaded(true);
        if (!cancelled) await wrapped.apply(loaded.doc, loaded.rev);
      } catch (error) {
        // Load failure means no lease: the leaf stays unloaded rather than
        // autosaving an empty document over the file on disk.
        if (!cancelled) console.error("Failed to load document", error);
      }
    })();
    return () => {
      cancelled = true;
      activeRef.current = false;
      const lease = leaseRef.current;
      leaseRef.current = null;
      void lease?.release().catch((error) => {
        console.error("Failed to flush document on release", error);
      });
    };
  }, [authority, tab.id, tab.path, debounceMs]);

  const mutated = useCallback(() => leaseRef.current?.mutated(), []);
  const flush = useCallback(
    () => leaseRef.current?.flush() ?? Promise.resolve(),
    [],
  );
  const resolveKeepMine = useCallback(
    () => leaseRef.current?.resolveKeepMine() ?? Promise.resolve(),
    [],
  );
  const resolveReload = useCallback(
    () => leaseRef.current?.resolveReload() ?? Promise.resolve(),
    [],
  );
  const rebase = useCallback((doc: unknown, rev?: DocumentRev) => {
    const lease = leaseRef.current;
    if (!lease) return;
    lease.rebase(doc, rev === undefined ? lease.revision() : rev);
  }, []);
  const revision = useCallback(
    () => leaseRef.current?.revision() ?? null,
    [],
  );
  const discard = useCallback(() => {
    authority.discardPath(tab.path);
    leaseRef.current = null;
    setIsLoaded(false);
    setHasConflict(false);
    servicesRef.current?.markTabDirty(tab.id, false);
  }, [authority, tab.id, tab.path]);

  useEffect(() => {
    const registry = servicesRef.current?.workingCopies;
    if (!registry) return;
    const registration = registry.register({
      id: tab.id,
      path: tab.path,
      isDirty: () => {
        const state = leaseRef.current?.state();
        return state === "dirty" || state === "conflict" || state === "deleted";
      },
      flush,
      discard,
    });
    return () => registration.dispose();
  }, [tab.id, tab.path, flush, discard]);

  return {
    isLoaded,
    hasConflict,
    mutated,
    flush,
    resolveKeepMine,
    resolveReload,
    rebase,
    revision,
    discard,
  };
}
