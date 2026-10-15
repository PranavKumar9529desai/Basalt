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
    try {
      await persistRef.current(serializeRef.current());
      isDirtyRef.current = false;
      servicesRef.current?.markTabDirty(tab.id, false);
    } catch (e) {
      console.error("Failed to save document", e);
    }
  }, [tab.id]);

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

  const markLoaded = useCallback(() => {
    isLoadedRef.current = true;
    isDirtyRef.current = false;
    setIsLoaded(true);
    servicesRef.current?.markTabDirty(tab.id, false);
  }, [tab.id]);

  useEffect(() => {
    isLoadedRef.current = false;
    isDirtyRef.current = false;
    setIsLoaded(false);
  }, [tab.path]);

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

  const { isLoaded, markLoaded, saveNow, triggerSave } = useDebouncedDocument<T>({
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
      markLoaded();
    })();
  }, [tab.path, markLoaded, label]);

  return { doc, isLoaded, applyMutation, saveNow };
}
