import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DocumentAuthority,
  DocumentLease,
  DocumentRev,
  FileChangeBatch,
  LeafAdapter,
  ViewTabInfo,
} from "@workspace/app-api";

export interface UseDrawingDocumentLeaseOptions<T> {
  readonly tab: ViewTabInfo;
  readonly authority: DocumentAuthority;
  readonly onFileChanged?: (handler: (batch: FileChangeBatch) => void) => () => void;
  readonly debounceMs?: number;
  readonly adapter: LeafAdapter<T>;
}

export interface DrawingDocumentLeaseHandle {
  isLoaded: boolean;
  hasConflict: boolean;
  mutated(): void;
  flush(): Promise<void>;
  resolveKeepMine(): Promise<void>;
  resolveReload(): Promise<void>;
  rebase(doc: unknown, rev?: DocumentRev): void;
  revision(): DocumentRev;
  discard(): void;
}

/**
 * React lifecycle adapter over the canonical `@workspace/app-api`
 * `DocumentAuthority` for the Drawing vendor island using injected context.
 */
export function useDrawingDocumentLease<T>({
  tab,
  authority,
  onFileChanged,
  debounceMs = 400,
  adapter,
}: UseDrawingDocumentLeaseOptions<T>): DrawingDocumentLeaseHandle {
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;
  const leaseRef = useRef<DocumentLease | null>(null);
  const activeRef = useRef(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);

  useEffect(() => {
    if (!onFileChanged) return;
    const handle = authority.attachExternalSource(onFileChanged);
    return () => handle.dispose();
  }, [authority, onFileChanged]);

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
        if (!cancelled) console.error("Failed to load drawing document", error);
      }
    })();
    return () => {
      cancelled = true;
      activeRef.current = false;
      const lease = leaseRef.current;
      leaseRef.current = null;
      void lease?.release().catch((error) => {
        console.error("Failed to flush drawing document on release", error);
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
  }, [authority, tab.path]);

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
