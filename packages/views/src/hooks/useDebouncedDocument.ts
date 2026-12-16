import { useCallback, useEffect, useRef, useState } from "react";
import { useViewServices } from "../services/useViewServices";
import type {
  FileChangeBatch,
  ViewServices,
  ViewTabInfo,
} from "../types/index";

/** Coded error identity for a stale document save (ADR-0140/44). */
export const DOCUMENT_CONFLICT_CODE = "conflict" as const;

/** Rejection carried by a save whose disk revision moved past the baseline. */
export class DocumentConflictError extends Error {
  readonly code: typeof DOCUMENT_CONFLICT_CODE = DOCUMENT_CONFLICT_CODE;

  constructor(message = "Document changed on disk before save") {
    super(message);
    this.name = "DocumentConflictError";
  }
}

/**
 * True only for the coded conflict contract (ADR-0140 decision 10): the
 * transport error's `code` (or its carried failure's `code`) is
 * `"conflict"`. Message text carries no contract.
 */
export function isDocumentConflictError(err: unknown): boolean {
  if (err instanceof DocumentConflictError) return true;
  if (typeof err === "object" && err !== null) {
    const shaped = err as Record<string, unknown>;
    if (shaped.code === DOCUMENT_CONFLICT_CODE) return true;
    const failure = shaped.failure;
    if (typeof failure === "object" && failure !== null) {
      const f = failure as Record<string, unknown>;
      if (f.code === DOCUMENT_CONFLICT_CODE) return true;
    }
    const error = shaped.error;
    if (typeof error === "object" && error !== null) {
      const e = error as Record<string, unknown>;
      if (e.code === DOCUMENT_CONFLICT_CODE) return true;
    }
  }
  return false;
}

function stableStringify(
  value: unknown,
  ancestors: Set<object>,
): string | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? String(value);
  }
  if (ancestors.has(value)) return '"[circular]"';
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value
        .map((item) => stableStringify(item, ancestors) ?? "null")
        .join(",")}]`;
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableStringify(record[key], ancestors)}`,
      )
      .join(",")}}`;
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Key-order-insensitive JSON fingerprint of a payload. Disk reads and
 * in-memory serializations reach the same fingerprint for the same
 * document even when object key order or `undefined` fields differ.
 */
export function stableDocumentFingerprint(value: unknown): string {
  try {
    return stableStringify(value, new Set()) ?? "undefined";
  } catch {
    return String(value);
  }
}

export interface DocumentSaveOptions {
  /** Skip the revision check and conflict gate (keep-mine resolution). */
  force?: boolean;
}

/**
 * Compare-and-swap expectation handed to `persist` on every save: the Rust
 * write path compares it against the current on-disk revision inside the
 * write, so an external edit landing between load and save conflicts
 * instead of being silently overwritten. `expectedRev` is the MD5 revision
 * captured at load/last save, `null` for expected-absent (the file did not
 * exist at baseline), and `undefined` only for leaves with no disk guard
 * (legacy blind writes). `force` is the keep-mine resolution.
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
  /**
   * Persist the document under the CAS expectation. Returns the revision
   * of the written bytes when the endpoint reports one (the next save's
   * expectation); `void`/`undefined` keeps the current expectation.
   */
  persist: (
    payload: T,
    cas: DocumentCasExpectation,
  ) => Promise<string | null | void>;
  /**
   * Fingerprint of a payload, compared disk-vs-baseline for the revision
   * check. Defaults to `stableDocumentFingerprint`.
   */
  fingerprint?: (payload: T) => string;
  /**
   * Read the document as currently on disk, in the same payload shape
   * `serialize` returns. Tells an own-save echo apart from an external
   * edit and arms the save CAS: the revision compare itself happens
   * atomically in Rust at persist time against the baseline captured at
   * load (see `markLoaded`'s rev), never against a probe read here.
   * Without it, clean leaves still reload on external change (when
   * `onExternalReload` is supplied) but saves carry no disk check.
   */
  readDisk?: () => Promise<T>;
  /**
   * Reload a clean leaf after an external edit. The callback applies the
   * new document to the leaf state and calls `markLoaded(path, payload)`.
   */
  onExternalReload?: () => void | Promise<void>;
  /** Notified when conflict state flips. */
  onConflictChange?: (conflicted: boolean) => void;
}

type TimerHandle = ReturnType<typeof setTimeout>;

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
  let services: ViewServices | null = null;
  try {
    services = useViewServices();
  } catch {
    // Services may be omitted in isolated unit tests
  }
  const servicesRef = useRef(services);
  servicesRef.current = services;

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
   *  THIS document through ITS OWN persist closure — flushing the outgoing
   *  payload through the incoming path's closure writes one document's bytes
   *  over another's file. */
  const docPathRef = useRef<string | null>(null);
  /** Per-document persist/serialize pair, captured at the render where the
   *  view named that document. */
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

  // Read through getters: a cleanup reads the document loaded at flush time.
  const getDocPath = useCallback(() => docPathRef.current, []);
  const getFlusher = useCallback(
    (docPath: string) => flushersRef.current.get(docPath),
    [],
  );
  const forgetFlusher = useCallback(
    (docPath: string) => flushersRef.current.delete(docPath),
    [],
  );

  const saveTimeoutRef = useRef<TimerHandle | null>(null);
  const isLoadedRef = useRef(false);
  const isDirtyRef = useRef(false);
  /** Fingerprint of the payload last loaded from or saved to disk. */
  const baselineFingerprintRef = useRef<string | null>(null);
  /**
   * MD5 revision of the disk bytes at load/last save — the CAS expectation
   * for the next persist. `undefined` = not captured (unknown); guarded
   * saves send it as explicit expected-absent rather than skipping.
   */
  const baselineRevRef = useRef<string | null | undefined>(undefined);
  const conflictRef = useRef(false);
  /** A save is between entry and settle; external events landing in this
   *  window are deferred to the settle recheck below. */
  const saveInFlightRef = useRef(false);
  const externalDuringSaveRef = useRef(false);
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

  /**
   * The CAS expectation for the next persist. Guarded leaves (a disk read
   * is wired) send an explicit expectation — a captured revision, or
   * expected-absent when no revision was captured — so the Rust compare
   * fails closed instead of the save skipping the check. Unguarded leaves
   * send `undefined` (legacy blind write).
   */
  const currentExpectedRev = useCallback((): string | null | undefined => {
    if (!readDiskRef.current) return undefined;
    return baselineRevRef.current ?? null;
  }, []);

  const cancelPendingSave = useCallback(() => {
    if (saveTimeoutRef.current !== null) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
  }, []);

  const clearConflictState = useCallback(() => {
    const wasConflicted = conflictRef.current;
    conflictRef.current = false;
    setHasConflict(false);
    if (wasConflicted) onConflictChangeRef.current?.(false);
  }, []);

  const enterConflict = useCallback(
    (reason: "modified" | "deleted") => {
      cancelPendingSave();
      const wasConflicted = conflictRef.current;
      conflictRef.current = true;
      setHasConflict(true);
      isDirtyRef.current = true;
      servicesRef.current?.markTabDirty(tab.id, true);
      if (!wasConflicted) {
        onConflictChangeRef.current?.(true);
        servicesRef.current?.showNotice?.(
          reason === "deleted"
            ? "File deleted on disk — your edits are kept. Resolve the conflict to save or reload."
            : "File changed on disk — your edits are kept. Resolve the conflict to save or reload.",
        );
      }
    },
    [tab.id, cancelPendingSave],
  );

  const runSaveNow = useCallback(
    async (options?: DocumentSaveOptions): Promise<void> => {
      if (!isLoadedRef.current) return;
      cancelPendingSave();
      const force = options?.force === true;
      if (conflictRef.current && !force) {
        throw new DocumentConflictError();
      }
      const docPath = getDocPath();
      const flusher = docPath ? getFlusher(docPath) : undefined;
      const payload = flusher ? flusher.serialize() : serializeRef.current();

      // Atomic CAS at persist time: the baseline revision captured at
      // load/last save travels into the Rust write path, which compares
      // it against the current on-disk revision under the per-path write
      // lock and returns the coded conflict on mismatch. An external
      // write landing between load and this call therefore conflicts
      // here instead of being silently overwritten, and a deleted file
      // stays deleted unless force (keep-mine) recreates it.
      const cas: DocumentCasExpectation = {
        expectedRev: currentExpectedRev(),
        force,
      };
      let savedRev: string | null | void;
      try {
        savedRev = flusher
          ? await flusher.persist(payload, cas)
          : await persistRef.current(payload, cas);
      } catch (e) {
        if (isDocumentConflictError(e)) {
          enterConflict("modified");
          throw e instanceof DocumentConflictError
            ? e
            : new DocumentConflictError(
                e instanceof Error ? e.message : undefined,
              );
        }
        console.error("Failed to save document", e);
        return;
      }

      if (typeof savedRev === "string" || savedRev === null) {
        baselineRevRef.current = savedRev;
      }
      baselineFingerprintRef.current = computeFingerprint(payload);
      if (force) clearConflictState();
      if (conflictRef.current) return;
      if (docPathRef.current !== docPath) return;
      // Edits landing during the write differ from what was sent; keep the
      // document dirty for the next triggerSave instead of clearing it.
      let settled = true;
      try {
        settled =
          computeFingerprint(serializeRef.current()) ===
          baselineFingerprintRef.current;
      } catch {
        settled = true;
      }
      if (settled) {
        isDirtyRef.current = false;
        servicesRef.current?.markTabDirty(tab.id, false);
      } else {
        isDirtyRef.current = true;
        servicesRef.current?.markTabDirty(tab.id, true);
      }
    },
    [
      tab.id,
      getDocPath,
      getFlusher,
      cancelPendingSave,
      computeFingerprint,
      currentExpectedRev,
      enterConflict,
      clearConflictState,
    ],
  );

  /**
   * Save entry point. The watcher echo of our own write can land while
   * the write is still in flight (dirty by definition at that point);
   * deferring the external decision to settle lets the baseline compare
   * tell the echo apart from a genuine external edit in the same window.
   */
  const saveNow = useCallback(
    async (options?: DocumentSaveOptions): Promise<void> => {
      const docPathAtEntry = getDocPath();
      saveInFlightRef.current = true;
      try {
        await runSaveNow(options);
      } finally {
        const deferred = externalDuringSaveRef.current;
        externalDuringSaveRef.current = false;
        saveInFlightRef.current = false;
        if (
          deferred &&
          isLoadedRef.current &&
          !conflictRef.current &&
          docPathRef.current === docPathAtEntry
        ) {
          if (isDirtyRef.current) {
            enterConflict("modified");
          } else if (
            readDiskRef.current &&
            baselineFingerprintRef.current !== null
          ) {
            try {
              const diskFingerprint = computeFingerprint(
                await readDiskRef.current(),
              );
              if (
                diskFingerprint !== baselineFingerprintRef.current &&
                isLoadedRef.current &&
                docPathRef.current === docPathAtEntry
              ) {
                if (isDirtyRef.current) enterConflict("modified");
                else await onExternalReloadRef.current?.();
              }
            } catch {
              // The probe read failed; leave settled state untouched.
            }
          } else if (!isDirtyRef.current) {
            await onExternalReloadRef.current?.();
          }
        }
      }
    },
    [runSaveNow, getDocPath, computeFingerprint, enterConflict],
  );

  const triggerSave = useCallback(() => {
    if (!isLoadedRef.current) return;
    isDirtyRef.current = true;
    servicesRef.current?.markTabDirty(tab.id, true);
    if (conflictRef.current) return;

    cancelPendingSave();
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      // Conflict rejections are already surfaced by saveNow itself.
      void saveNow().catch(() => undefined);
    }, debounceMs);
  }, [saveNow, tab.id, debounceMs, cancelPendingSave]);

  /** Fixture teardown: drop the pending write and dirty state in one step. The
   *  unmount flush guard reads the same refs, so it sees a clean document and
   *  leaves a deleted path untouched while real documents keep their flush. */
  const discard = useCallback(() => {
    cancelPendingSave();
    const docPath = getDocPath();
    if (docPath) forgetFlusher(docPath);
    docPathRef.current = null;
    isLoadedRef.current = false;
    isDirtyRef.current = false;
    baselineFingerprintRef.current = null;
    baselineRevRef.current = undefined;
    clearConflictState();
    setIsLoaded(false);
    servicesRef.current?.markTabDirty(tab.id, false);
  }, [
    tab.id,
    getDocPath,
    forgetFlusher,
    cancelPendingSave,
    clearConflictState,
  ]);

  /** `loadedPath` is the document the payload was read from — never the path
   *  the view names now (a read outlives the repoint that superseded it).
   *  `baselinePayload`, when supplied, is the disk-shaped payload the
   *  revision check compares later reads against. `baselineRev` is the
   *  MD5 revision of the disk bytes the payload was read from (atomically,
   *  via the read-with-rev endpoint): the CAS expectation for the next
   *  save. Omitted means unknown — guarded saves then send explicit
   *  expected-absent and fail closed if the file exists. */
  const markLoaded = useCallback(
    (loadedPath: string, baselinePayload?: T, baselineRev?: string | null) => {
      if (loadedPath !== pathRef.current) return;
      docPathRef.current = loadedPath;
      isLoadedRef.current = true;
      isDirtyRef.current = false;
      baselineRevRef.current = baselineRev;
      setIsLoaded(true);
      if (baselinePayload !== undefined) {
        baselineFingerprintRef.current = computeFingerprint(baselinePayload);
      } else {
        try {
          baselineFingerprintRef.current = computeFingerprint(
            serializeRef.current(),
          );
        } catch {
          baselineFingerprintRef.current = null;
        }
      }
      clearConflictState();
      servicesRef.current?.markTabDirty(tab.id, false);
    },
    [tab.id, computeFingerprint, clearConflictState],
  );

  /** Re-seed the revision baseline without touching loaded/dirty state.
   *  `rev`, when supplied, replaces the CAS expectation; omitted keeps it
   *  (a pure in-memory transform such as a view-mode toggle writes no
   *  bytes, so the captured revision still describes disk). */
  const syncBaseline = useCallback(
    (payload: T, rev?: string | null) => {
      baselineFingerprintRef.current = computeFingerprint(payload);
      if (rev !== undefined) baselineRevRef.current = rev;
    },
    [computeFingerprint],
  );

  const resolveConflictKeepMine = useCallback(
    () => saveNow({ force: true }),
    [saveNow],
  );

  const resolveConflictReload = useCallback(async () => {
    cancelPendingSave();
    const reload = onExternalReloadRef.current;
    if (!reload) {
      // Fail closed: with no reload callback nothing has discarded the
      // in-memory edits or re-based the document on disk, so resolving
      // would silently drop the conflict (and the edits) while nulling
      // the baseline the revision check needs. Keep conflict, dirty
      // state and baseline untouched; keep-mine remains available.
      return;
    }
    await reload();
    // A callback that applied the disk payload via markLoaded already
    // cleared conflict and dirty state (and re-based baseline rev via
    // syncBaseline). If it did not, the reload did not actually resolve
    // anything — keep the conflict/dirty/baseline intact instead of
    // pretending the edits were discarded.
  }, [cancelPendingSave]);

  const handleExternalChange = useCallback(
    async (batch: FileChangeBatch) => {
      if (!isLoadedRef.current) return;
      const myPath = docPathRef.current ?? pathRef.current;
      const truncated = batch.truncated === true;
      const change = batch.changes.find((c) => c.path === myPath);
      if (!truncated && !change && !batch.paths.has(myPath)) return;
      const kind = change?.kind ?? "modified";

      if (kind === "deleted") {
        enterConflict("deleted");
        return;
      }
      if (saveInFlightRef.current) {
        externalDuringSaveRef.current = true;
        return;
      }
      if (isDirtyRef.current || conflictRef.current) {
        enterConflict("modified");
        return;
      }
      // Clean leaf: an own-save echo or a no-op touch reads back identical
      // to the baseline and leaves the leaf alone; a real external edit
      // differs and reloads the leaf in place.
      const readDisk = readDiskRef.current;
      if (readDisk && baselineFingerprintRef.current !== null) {
        let diskFingerprint: string;
        try {
          diskFingerprint = computeFingerprint(await readDisk());
        } catch {
          return;
        }
        if (diskFingerprint === baselineFingerprintRef.current) return;
        if (!isLoadedRef.current || docPathRef.current !== myPath) return;
        if (isDirtyRef.current || conflictRef.current) {
          enterConflict("modified");
          return;
        }
      }
      await onExternalReloadRef.current?.();
    },
    [computeFingerprint, enterConflict],
  );

  useEffect(() => {
    isLoadedRef.current = false;
    isDirtyRef.current = false;
    baselineFingerprintRef.current = null;
    baselineRevRef.current = undefined;
    clearConflictState();
    setIsLoaded(false);
  }, [tab.path, clearConflictState]);

  // Per-path external-change subscription (ADR-0140/44), active only for
  // leaves that wired a disk read or a reload callback. The shell maps
  // `onFileChanged` onto the ingress batch stream; relevance (path match,
  // dirty state, disk fingerprint) is decided here.
  useEffect(() => {
    const onFileChanged = servicesRef.current?.onFileChanged;
    if (!onFileChanged) return;
    if (!readDiskRef.current && !onExternalReloadRef.current) return;
    const unsubscribe = onFileChanged((batch) => {
      void handleExternalChange(batch).catch((e) => {
        console.error("Failed to handle external document change", e);
      });
    });
    return () => unsubscribe();
  }, [tab.id, tab.path, services, handleExternalChange]);

  useEffect(() => {
    const tabId = tab.id;
    return () => {
      cancelPendingSave();
      const docPath = getDocPath();
      const flusher = docPath ? getFlusher(docPath) : undefined;
      // A conflicted document's bytes stay off disk: the external version
      // on disk wins over a blind flush of the losing edits.
      if (
        isLoadedRef.current &&
        isDirtyRef.current &&
        flusher &&
        !conflictRef.current
      ) {
        flusher
          .persist(flusher.serialize(), {
            expectedRev: currentExpectedRev(),
            force: false,
          })
          .catch((e) => {
            if (!isDocumentConflictError(e)) console.error(e);
          });
        servicesRef.current?.markTabDirty(tabId, false);
      }
      if (docPath) forgetFlusher(docPath);
      docPathRef.current = null;
      isLoadedRef.current = false;
      isDirtyRef.current = false;
    };
  }, [
    tab.id,
    tab.path,
    getDocPath,
    getFlusher,
    forgetFlusher,
    cancelPendingSave,
    currentExpectedRev,
  ]);

  useEffect(() => {
    const registry = servicesRef.current?.workingCopies;
    if (!registry) return;
    const registration = registry.register({
      id: tab.id,
      path: tab.path,
      isDirty: () => isLoadedRef.current && isDirtyRef.current,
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
  read: () => Promise<T>;
  /**
   * Atomic read-with-revision used for load and external reload when
   * supplied: the returned rev seeds the save CAS baseline. Without it
   * the model loads through `read` and saves send expected-absent.
   */
  readWithRev?: () => Promise<DocumentWithRev<T>>;
  persist: (
    doc: T,
    cas: DocumentCasExpectation,
  ) => Promise<string | null | void>;
  label?: string;
  fingerprint?: (doc: T) => string;
  /**
   * Opt into per-path external reload + conflict guarding: a clean leaf
   * reloads on external edits, a dirty leaf surfaces a conflict, and
   * overwrite saves carry the disk revision CAS.
   */
  guardExternalChanges?: boolean;
}

export function useDocumentModel<T>({
  tab,
  debounceMs,
  read,
  readWithRev,
  persist,
  label = "document",
  fingerprint,
  guardExternalChanges = false,
}: UseDocumentModelOptions<T>) {
  const [doc, setDoc] = useState<T | null>(null);
  const docRef = useRef<T | null>(null);

  const readRef = useRef(read);
  readRef.current = read;
  const readWithRevRef = useRef(readWithRev);
  readWithRevRef.current = readWithRev;
  const reloadRef = useRef<(() => Promise<void>) | null>(null);

  const readForLoad = useCallback(async (): Promise<{
    doc: T;
    rev?: string | null;
  }> => {
    const withRev = readWithRevRef.current;
    if (withRev) {
      const loaded = await withRev();
      return { doc: loaded.doc, rev: loaded.rev };
    }
    return { doc: await readRef.current() };
  }, []);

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
    readDisk: guardExternalChanges ? () => readRef.current() : undefined,
    onExternalReload: guardExternalChanges
      ? () => reloadRef.current?.()
      : undefined,
  });

  reloadRef.current = async () => {
    const { doc: loaded, rev } = await readForLoad();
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
      let loaded: T | undefined;
      let loadedRev: string | null | undefined;
      try {
        const result = await readForLoad();
        if (cancelled) return;
        loaded = result.doc;
        loadedRev = result.rev;
        docRef.current = loaded;
        setDoc(loaded);
      } catch (e) {
        console.error(`Failed to load ${label}`, e);
      }
      if (cancelled) return;
      if (loaded !== undefined) markLoaded(tab.path, loaded, loadedRev);
      else markLoaded(tab.path);
    })();
    return () => {
      cancelled = true;
    };
  }, [tab.path, markLoaded, label, readForLoad]);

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
