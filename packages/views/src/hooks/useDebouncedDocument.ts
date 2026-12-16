import { useCallback, useEffect, useRef, useState } from "react";

import { useViewServices } from "../services/useViewServices";
import { DocumentAuthority } from "../document/authority";
import { stableDocumentFingerprint } from "../document/fingerprint";
import type {
  DocumentLease,
  DocumentRev,
  LeafAdapter,
} from "../document/types";
import type { ViewServices, ViewTabInfo } from "../types/index";

export {
  DocumentConflictError,
  DOCUMENT_CONFLICT_CODE,
  isDocumentConflictError,
} from "../document/types";
export { stableDocumentFingerprint } from "../document/fingerprint";

export interface DocumentSaveOptions {
  /** Skip the revision check and conflict gate (keep-mine resolution). */
  force?: boolean;
}

/**
 * Compare-and-swap expectation handed to `persist`: the revision captured at
 * load/last save (`null` = expected absent), compared inside the Rust write
 * under the per-path lock. `force` is the keep-mine resolution.
 */
export interface DocumentCasExpectation {
  expectedRev: string | null | undefined;
  force: boolean;
}

export interface UseDebouncedDocumentOptions<T> {
  tab: ViewTabInfo;
  /** Debounce window in ms (canvas 500, kanban 450, drawing 400). */
  debounceMs?: number;
  /** Read the current document at save time. */
  serialize: () => T;
  /** Persist under the CAS expectation; the written revision chains on. */
  persist: (
    payload: T,
    cas: DocumentCasExpectation,
  ) => Promise<string | null | void>;
  /** Fingerprint of a payload; defaults to stable JSON hashing. */
  fingerprint?: (payload: T) => string;
  /** Read the document as currently on disk (probe read for clean reloads). */
  readDisk?: () => Promise<T>;
  /** Apply an external reload to leaf state (normally via `markLoaded`). */
  onExternalReload?: () => void | Promise<void>;
  /** Notified when conflict state flips. */
  onConflictChange?: (conflicted: boolean) => void;
}

/** Read the view services without requiring a provider (isolated tests). */
function readServices(): ViewServices | null {
  try {
    return useViewServices();
  } catch {
    return null;
  }
}

/** Hub-owned authority when services provide one; a per-hook one otherwise. */
function useDocumentAuthority(services: ViewServices | null): DocumentAuthority {
  const holder = useRef<{ authority: DocumentAuthority; owned: boolean } | null>(
    null,
  );
  if (!holder.current) {
    holder.current = services?.documentAuthority
      ? { authority: services.documentAuthority, owned: false }
      : { authority: new DocumentAuthority(), owned: true };
  }
  const owned = holder.current.owned;
  const authority = holder.current.authority;
  useEffect(() => {
    if (!owned) return;
    return () => authority.dispose();
  }, [authority, owned]);
  return authority;
}

export function useDebouncedDocument<T>({
  tab,
  debounceMs = 500,
  serialize,
  persist,
  fingerprint,
  readDisk,
  onExternalReload,
  onConflictChange,
}: UseDebouncedDocumentOptions<T>) {
  const services = readServices();
  const servicesRef = useRef(services);
  servicesRef.current = services;
  const authority = useDocumentAuthority(services);

  const serializeRef = useRef(serialize);
  serializeRef.current = serialize;
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const fingerprintRef = useRef(fingerprint);
  fingerprintRef.current = fingerprint;
  const readDiskRef = useRef(readDisk);
  readDiskRef.current = readDisk;
  const onExternalReloadRef = useRef(onExternalReload);
  onExternalReloadRef.current = onExternalReload;
  const onConflictChangeRef = useRef(onConflictChange);
  onConflictChangeRef.current = onConflictChange;

  /** Path this view currently names (updated every render). */
  const pathRef = useRef(tab.path);
  pathRef.current = tab.path;
  /** Path of the document the loaded payload belongs to. A repoint flushes
   *  THIS document through ITS OWN persist closure. */
  const docPathRef = useRef<string | null>(null);
  const flushersRef = useRef(
    new Map<
      string,
      {
        persist: (
          doc: T,
          cas: DocumentCasExpectation,
        ) => Promise<string | null | void>;
        serialize: () => T;
      }
    >(),
  );
  flushersRef.current.set(tab.path, { persist, serialize });

  const leaseRef = useRef<DocumentLease | null>(null);
  /** Set when `markLoaded` actually re-based the lease during an apply. */
  const appliedRef = useRef(false);
  const isLoadedRef = useRef(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);

  const computeFingerprint = useCallback((payload: T): string => {
    const custom = fingerprintRef.current;
    if (custom) {
      try {
        return custom(payload);
      } catch {
        return stableDocumentFingerprint(payload);
      }
    }
    return stableDocumentFingerprint(payload);
  }, []);

  const createAdapter = useCallback(
    (docPath: string): LeafAdapter<T> => ({
      serialize: () =>
        flushersRef.current.get(docPath)?.serialize() ??
        serializeRef.current(),
      load: async () => {
        const read = readDiskRef.current;
        const doc = read ? await read() : serializeRef.current();
        // The revision is only used for the probe's echo compare; the
        // baseline advances from the leaf's own verified read on apply.
        return { doc, rev: leaseRef.current?.revision() ?? null };
      },
      persist: async (doc, cas) => {
        const flusher = flushersRef.current.get(docPath);
        const expectation: DocumentCasExpectation = {
          expectedRev: cas.expected,
          force: cas.force,
        };
        const saved = await (flusher
          ? flusher.persist(doc, expectation)
          : persistRef.current(doc, expectation));
        if (typeof saved === "string" || saved === null) return saved;
        // Legacy endpoints without a revision reply keep the baseline.
        return leaseRef.current?.revision() ?? null;
      },
      fingerprint: computeFingerprint,
      apply: async () => {
        appliedRef.current = false;
        await onExternalReloadRef.current?.();
        return appliedRef.current;
      },
      onConflict: (state) => {
        const conflicted = state !== null;
        setHasConflict(conflicted);
        onConflictChangeRef.current?.(conflicted);
        if (conflicted) {
          servicesRef.current?.showNotice?.(
            state === "deleted"
              ? "File deleted on disk — your edits are kept. Resolve the conflict to save or reload."
              : "File changed on disk — your edits are kept. Resolve the conflict to save or reload.",
          );
        }
      },
      onStateChange: (state) => {
        servicesRef.current?.markTabDirty(tab.id, state !== "clean");
        setHasConflict(state === "conflict" || state === "deleted");
      },
    }),
    [computeFingerprint, tab.id],
  );

  const markLoaded = useCallback(
    (loadedPath: string, baselinePayload?: T, baselineRev?: string | null) => {
      if (loadedPath !== pathRef.current) return;
      docPathRef.current = loadedPath;
      isLoadedRef.current = true;
      setIsLoaded(true);
      const doc =
        baselinePayload !== undefined
          ? baselinePayload
          : serializeRef.current();
      const rev: DocumentRev = baselineRev ?? null;
      const existing = leaseRef.current;
      if (existing) {
        // Same document (or a reload of it): refresh the shared baseline
        // from this verified read instead of opening a second lease.
        existing.rebase(doc, rev);
        appliedRef.current = true;
        return;
      }
      const adapter = createAdapter(loadedPath);
      const lease = authority.acquire(
        loadedPath,
        tab.id,
        adapter,
        { doc, rev },
        { debounceMs },
      );
      leaseRef.current = lease;
      appliedRef.current = true;
      const state = lease.state();
      if (state === "conflict") adapter.onConflict?.("modified");
      else if (state === "deleted") adapter.onConflict?.("deleted");
      servicesRef.current?.markTabDirty(tab.id, state !== "clean");
    },
    [authority, createAdapter, debounceMs, tab.id],
  );

  const saveNow = useCallback(
    async (options?: DocumentSaveOptions): Promise<void> => {
      const lease = leaseRef.current;
      if (!lease || !isLoadedRef.current) return;
      if (options?.force) await lease.resolveKeepMine();
      else await lease.flush();
    },
    [],
  );

  const triggerSave = useCallback(() => {
    if (!isLoadedRef.current) return;
    leaseRef.current?.mutated();
  }, []);

  const syncBaseline = useCallback((payload: T, rev?: string | null) => {
    const lease = leaseRef.current;
    if (!lease) return;
    lease.rebase(payload, rev === undefined ? lease.revision() : rev);
  }, []);

  const resolveConflictKeepMine = useCallback(
    () => leaseRef.current?.resolveKeepMine() ?? Promise.resolve(),
    [],
  );

  const resolveConflictReload = useCallback(
    () => leaseRef.current?.resolveReload() ?? Promise.resolve(),
    [],
  );

  const discard = useCallback(() => {
    const docPath = docPathRef.current;
    if (docPath) {
      authority.discardPath(docPath);
      flushersRef.current.delete(docPath);
    }
    leaseRef.current = null;
    docPathRef.current = null;
    isLoadedRef.current = false;
    setIsLoaded(false);
    setHasConflict(false);
    servicesRef.current?.markTabDirty(tab.id, false);
    onConflictChangeRef.current?.(false);
  }, [authority, tab.id]);

  // One external subscription per authority, ref-counted across leaves.
  useEffect(() => {
    const subscribe = servicesRef.current?.onFileChanged;
    if (!subscribe) return;
    const handle = authority.attachExternalSource(subscribe);
    return () => handle.dispose();
  }, [authority, services, tab.id]);

  // Path change/unmount: flush this document under CAS through its own
  // closure, then unregister the lease.
  useEffect(() => {
    return () => {
      const lease = leaseRef.current;
      leaseRef.current = null;
      docPathRef.current = null;
      isLoadedRef.current = false;
      void lease?.release().catch((error) => {
        console.error("Failed to flush document on release", error);
      });
    };
  }, [tab.path]);

  useEffect(() => {
    const registry = servicesRef.current?.workingCopies;
    if (!registry) return;
    const registration = registry.register({
      id: tab.id,
      path: tab.path,
      isDirty: () =>
        isLoadedRef.current &&
        (leaseRef.current?.state() === "dirty" ||
          leaseRef.current?.state() === "conflict" ||
          leaseRef.current?.state() === "deleted"),
      flush: saveNow,
      discard,
    });
    return () => registration.dispose();
  }, [tab.id, tab.path, saveNow, discard]);

  return {
    isLoaded,
    hasConflict,
    markLoaded,
    saveNow,
    triggerSave,
    discard,
    syncBaseline,
    resolveConflictKeepMine,
    resolveConflictReload,
  };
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
 * lease at all (never a clean-looking empty document).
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
  const reloadRef = useRef<(() => Promise<void>) | null>(null);

  const {
    isLoaded,
    hasConflict,
    markLoaded,
    saveNow,
    triggerSave,
    discard,
    resolveConflictKeepMine,
    resolveConflictReload,
  } = useDebouncedDocument<T>({
    tab,
    debounceMs,
    serialize: () => docRef.current as T,
    persist,
    fingerprint,
    readDisk: () => readWithRevRef.current().then((loaded) => loaded.doc),
    onExternalReload: () => reloadRef.current?.(),
  });

  reloadRef.current = async () => {
    const { doc: loaded, rev } = await readWithRevRef.current();
    docRef.current = loaded;
    setDoc(loaded);
    markLoaded(tab.path, loaded, rev);
  };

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
    let cancelled = false;
    void (async () => {
      try {
        const { doc: loaded, rev } = await readWithRevRef.current();
        if (cancelled) return;
        docRef.current = loaded;
        setDoc(loaded);
        markLoaded(tab.path, loaded, rev);
      } catch (e) {
        // Load failure means no lease: the leaf stays unloaded and can
        // never autosave an empty document over the file on disk.
        console.error(`Failed to load ${label}`, e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab.path, markLoaded, label]);

  return {
    doc,
    isLoaded,
    hasConflict,
    applyMutation,
    saveNow,
    discard,
    resolveConflictKeepMine,
    resolveConflictReload,
  };
}
