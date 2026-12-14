import { useCallback, useEffect, useRef, useState } from "react";
import { useViewServices } from "../services/useViewServices";
import type { ViewServices, ViewTabInfo } from "../types/index";

export interface UseDebouncedDocumentOptions<T> {
  tab: ViewTabInfo;
  /** Debounce window in ms (canvas 500, kanban 450, drawing 400). */
  debounceMs?: number;
  /** Read the current document at save time. */
  serialize: () => T;
  /** Persist the document. */
  persist: (payload: T) => Promise<void>;
}

type TimerHandle = ReturnType<typeof setTimeout>;

export function useDebouncedDocument<T>({
  tab,
  debounceMs = 500,
  serialize,
  persist,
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

  /** Path this view currently names (updated every render). */
  const pathRef = useRef(tab.path);
  pathRef.current = tab.path;
  /** Path of the document the loaded payload belongs to. A repoint must flush
   *  THIS document through ITS OWN persist closure — flushing the outgoing
   *  payload through the incoming path's closure writes one document's bytes
   *  over another's file. */
  const docPathRef = useRef<string | null>(null);
  /** Per-document persist/serialize pair, captured at the render where the
   *  view named that document. */
  const flushersRef = useRef(
    new Map<string, { persist: (doc: T) => Promise<void>; serialize: () => T }>(),
  );
  flushersRef.current.set(tab.path, { persist, serialize });

  // Read through getters: a cleanup must see the document that was loaded at
  // flush time, which by definition is only known then (not at effect setup).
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
  const [isLoaded, setIsLoaded] = useState(false);

  const saveNow = useCallback(async () => {
    if (!isLoadedRef.current) return;
    if (saveTimeoutRef.current !== null) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const docPath = getDocPath();
    const flusher = docPath ? getFlusher(docPath) : undefined;
    try {
      if (flusher) await flusher.persist(flusher.serialize());
      else await persistRef.current(serializeRef.current());
      isDirtyRef.current = false;
      servicesRef.current?.markTabDirty(tab.id, false);
    } catch (e) {
      console.error("Failed to save document", e);
    }
  }, [tab.id, getDocPath, getFlusher]);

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

  /** Fixture teardown: drop the pending write and dirty state in one step. The
   *  unmount flush guard reads the same refs, so it sees a clean document and
   *  leaves a deleted path untouched while real documents keep their flush. */
  const discard = useCallback(() => {
    if (saveTimeoutRef.current !== null) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const docPath = getDocPath();
    if (docPath) forgetFlusher(docPath);
    docPathRef.current = null;
    isLoadedRef.current = false;
    isDirtyRef.current = false;
    setIsLoaded(false);
    servicesRef.current?.markTabDirty(tab.id, false);
  }, [tab.id, getDocPath, forgetFlusher]);

  /** `loadedPath` is the document the payload was read from — never the path
   *  the view names now (a read can outlive the repoint that superseded it). */
  const markLoaded = useCallback(
    (loadedPath: string) => {
      if (loadedPath !== pathRef.current) return;
      docPathRef.current = loadedPath;
      isLoadedRef.current = true;
      isDirtyRef.current = false;
      setIsLoaded(true);
      servicesRef.current?.markTabDirty(tab.id, false);
    },
    [tab.id],
  );

  useEffect(() => {
    isLoadedRef.current = false;
    isDirtyRef.current = false;
    setIsLoaded(false);
  }, [tab.path]);

  useEffect(() => {
    const tabId = tab.id;
    return () => {
      if (saveTimeoutRef.current !== null) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      const docPath = getDocPath();
      const flusher = docPath ? getFlusher(docPath) : undefined;
      if (isLoadedRef.current && isDirtyRef.current && flusher) {
        flusher.persist(flusher.serialize()).catch(console.error);
        servicesRef.current?.markTabDirty(tabId, false);
      }
      if (docPath) forgetFlusher(docPath);
      docPathRef.current = null;
      isLoadedRef.current = false;
      isDirtyRef.current = false;
    };
  }, [tab.id, tab.path, getDocPath, getFlusher, forgetFlusher]);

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

  return { isLoaded, markLoaded, saveNow, triggerSave, discard };
}

export interface UseDocumentModelOptions<T> {
  tab: ViewTabInfo;
  debounceMs: number;
  read: () => Promise<T>;
  persist: (doc: T) => Promise<void>;
  label?: string;
}

export function useDocumentModel<T>({
  tab,
  debounceMs,
  read,
  persist,
  label = "document",
}: UseDocumentModelOptions<T>) {
  const [doc, setDoc] = useState<T | null>(null);
  const docRef = useRef<T | null>(null);

  const readRef = useRef(read);
  readRef.current = read;

  const { isLoaded, markLoaded, saveNow, triggerSave, discard } =
    useDebouncedDocument<T>({
      tab,
      debounceMs,
      serialize: () => docRef.current as T,
      persist,
    });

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
      }
      markLoaded(tab.path);
    })();
  }, [tab.path, markLoaded, label]);

  return { doc, isLoaded, applyMutation, saveNow, discard };
}
