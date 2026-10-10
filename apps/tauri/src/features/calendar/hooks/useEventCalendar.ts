/**
 * Calendar load + autosave (ADR-051 §2.4) — the `useDocumentModel` config
 * call: load via `read_calendar` on mount, 450 ms debounced `save_calendar` on
 * mutation, flush on unmount ONLY when loaded AND dirty.
 *
 * The load/dirty/debounce/flush policy and the state + mutation glue live in
 * `useDocumentModel` (packages/views); this hook supplies only the
 * calendar-shaped commands and renames the doc to `model` for its callers.
 */

import { invoke } from "@tauri-apps/api/core";
import type { LeafProps } from "@workspace/views";
import { useDocumentModel } from "@workspace/views";
import type { CalendarModel } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseEventCalendarOptions {
  tab: LeafProps["tab"];
}

export function useEventCalendar({ tab }: UseEventCalendarOptions) {
  const { doc: model, isLoaded, applyMutation, saveNow } =
    useDocumentModel<CalendarModel>({
      tab,
      debounceMs: SAVE_DEBOUNCE_MS,
      label: "calendar",
      read: () => invoke<CalendarModel>("read_calendar", { path: tab.path }),
      persist: (m) => invoke("save_calendar", { path: tab.path, model: m }),
    });

  return {
    model,
    isLoaded,
    applyMutation,
    saveNow,
  };
}
