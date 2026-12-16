/**
 * Calendar load + autosave (ADR-051) — the `useDocumentModel` config
 * call: load via `read_calendar_with_rev` on mount, 450 ms debounced
 * `save_calendar` on mutation under the loaded revision CAS, flush on
 * unmount ONLY when loaded AND dirty.
 *
 * The load/dirty/debounce/flush policy and the state + mutation glue live in
 * `useDocumentModel` (packages/views); this hook supplies only the
 * calendar-shaped commands and renames the doc to `model` for its callers.
 * Conflict surfacing is the shared document kernel's (`hasConflict` state
 * plus its generic notice via view services); this leaf adds no UI of its own.
 */

import { expectSuccess } from "@workspace/platform";
import type { ViewProps } from "@workspace/views";
import {
  useDocumentModel,
  useViewServices,
  getViewEndpoints,
} from "@workspace/views";
import type { CalendarModel } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseEventCalendarOptions {
  tab: ViewProps["tab"];
}

export function useEventCalendar({ tab }: UseEventCalendarOptions) {
  const queries =
    useViewServices()?.endpoints?.queries ?? getViewEndpoints().queries;
  const {
    doc: model,
    isLoaded,
    hasConflict,
    applyMutation,
    saveNow,
    resolveConflictKeepMine,
    resolveConflictReload,
  } = useDocumentModel<CalendarModel>({
    tab,
    debounceMs: SAVE_DEBOUNCE_MS,
    label: "calendar",
    guardExternalChanges: true,
    read: () => queries.read_calendar({ path: tab.path }).then(expectSuccess),
    readWithRev: () =>
      queries
        .read_calendar_with_rev({ path: tab.path })
        .then(expectSuccess)
        .then((loaded) => ({ doc: loaded.model, rev: loaded.rev })),
    persist: (m, cas) =>
      queries
        .save_calendar({
          path: tab.path,
          model: m,
          expected_rev: cas.expectedRev,
          force: cas.force,
        })
        .then(expectSuccess),
  });

  return {
    model,
    isLoaded,
    hasConflict,
    applyMutation,
    saveNow,
    resolveConflictKeepMine,
    resolveConflictReload,
  };
}
