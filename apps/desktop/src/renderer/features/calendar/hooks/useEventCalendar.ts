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
 * plus its generic notice via view services); the view renders the shared
 * conflict banner over the keep-mine/reload resolvers returned here.
 */

import { expectSuccess } from "@workspace/platform";
import type { ViewProps } from "@workspace/views";
import { getViewServices, getViewEndpoints } from "@workspace/views";
import { useDocumentModel } from "@workspace/views/react";
import type { CalendarModel } from "../types";

const SAVE_DEBOUNCE_MS = 450;

export interface UseEventCalendarOptions {
  tab: ViewProps["tab"];
}

export function useEventCalendar({ tab }: UseEventCalendarOptions) {
  // Resolved lazily: callbacks run long after render.
  const queriesOf = () =>
    getViewServices()?.endpoints?.queries ?? getViewEndpoints().queries;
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
    readWithRev: () =>
      queriesOf()
        .read_calendar_with_rev({ path: tab.path })
        .then(expectSuccess)
        .then((loaded) => ({ doc: loaded.model, rev: loaded.rev })),
    persist: (m, cas) =>
      queriesOf()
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
