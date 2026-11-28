/**
 * Calendar load + autosave (ADR-051) — the `useDocumentModel` config
 * call: load via `read_calendar` on mount, 450 ms debounced `save_calendar` on
 * mutation, flush on unmount ONLY when loaded AND dirty.
 *
 * The load/dirty/debounce/flush policy and the state + mutation glue live in
 * `useDocumentModel` (packages/views); this hook supplies only the
 * calendar-shaped commands and renames the doc to `model` for its callers.
 */

import { expectSuccess, queries } from "@workspace/platform";
import type { ViewProps } from "@workspace/views";
import { useDocumentModel } from "@workspace/views";
import type { CalendarModel } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseEventCalendarOptions {
  tab: ViewProps["tab"];
}

export function useEventCalendar({ tab }: UseEventCalendarOptions) {
  const {
    doc: model,
    isLoaded,
    applyMutation,
    saveNow,
  } = useDocumentModel<CalendarModel>({
    tab,
    debounceMs: SAVE_DEBOUNCE_MS,
    label: "calendar",
    read: () => queries.read_calendar({ path: tab.path }).then(expectSuccess),
    persist: (m) =>
      queries.save_calendar({ path: tab.path, model: m }).then(expectSuccess),
  });

  return {
    model,
    isLoaded,
    applyMutation,
    saveNow,
  };
}
