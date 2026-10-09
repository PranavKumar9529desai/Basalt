/**
 * Calendar load + autosave — the `useKanbanBoard` pattern (ADR-042 §2.4):
 * load via `read_calendar` on mount, 450 ms debounced `save_calendar` on
 * mutation, flush on unmount ONLY when loaded AND dirty. The
 * load/dirty/debounce/flush policy lives in `useDebouncedDocument`; this
 * hook supplies the calendar-shaped callbacks. Never saves before the first
 * load resolves.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { LeafProps } from "@workspace/views";
import { useDebouncedDocument } from "@workspace/views";
import type { CalendarModel } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseEventCalendarOptions {
  tab: LeafProps["tab"];
}

export function useEventCalendar({ tab }: UseEventCalendarOptions) {
  const [model, setModel] = useState<CalendarModel | null>(null);
  const modelRef = useRef<CalendarModel | null>(null);

  const { isLoaded, markLoaded, saveNow, triggerSave } =
    useDebouncedDocument<CalendarModel>({
      tab,
      debounceMs: SAVE_DEBOUNCE_MS,
      serialize: () => modelRef.current!,
      persist: (m) => invoke("save_calendar", { path: tab.path, model: m }),
    });

  /**
   * Commit a pure model mutation: render the new state immediately, then
   * debounce the write. Reading from `modelRef` keeps the updater free of
   * side effects (safe under StrictMode double-invocation).
   */
  const applyMutation = useCallback(
    (mutate: (model: CalendarModel) => CalendarModel) => {
      const prev = modelRef.current;
      if (!prev) return;
      const next = mutate(prev);
      modelRef.current = next;
      setModel(next);
      triggerSave();
    },
    [triggerSave],
  );

  const loadModel = useCallback(async () => {
    try {
      const loaded: CalendarModel = await invoke("read_calendar", {
        path: tab.path,
      });
      modelRef.current = loaded;
      setModel(loaded);
      markLoaded();
    } catch (e) {
      console.error("Failed to load calendar", e);
      // Load failure still unblocks the UI (empty model) — a failed read
      // must not leave the tab stuck on "isLoaded=false".
      markLoaded();
    }
  }, [tab.path, markLoaded]);

  useEffect(() => {
    void loadModel();
  }, [loadModel]);

  return {
    model,
    isLoaded,
    applyMutation,
    saveNow,
  };
}
