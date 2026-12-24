import { useCallback } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { leafModeForEvent, type LeafMode } from "@workspace/utils";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { lineFromRowId } from "../lib/rowIdentity";
import type { BaseRow } from "../types";

export interface BasesNoteScope {
  tabId: string;
}

interface PendingBasesClick extends BasesNoteScope {
  mode: LeafMode | undefined;
}

let pendingClick: PendingBasesClick | null = null;

/** Record the active Bases tab and modifier keys during click capture so leaf bodies
 *  that omit the click event still preserve Cmd/Ctrl + click. */
export function captureBasesClick(tabId: string, event: MouseEvent): void {
  pendingClick = {
    tabId,
    mode: leafModeForEvent(event) ?? undefined,
  };
  queueMicrotask(() => {
    pendingClick = null;
  });
}

function resolveClickMode(
  eventOrMode?: MouseEvent | ReactMouseEvent | LeafMode,
): LeafMode | undefined {
  if (typeof eventOrMode === "string") return eventOrMode;
  if (!eventOrMode) return undefined;
  const native =
    "nativeEvent" in eventOrMode ? eventOrMode.nativeEvent : eventOrMode;
  return leafModeForEvent(native) ?? undefined;
}

/**
 * The only place Bases talks to notes: `openNote` routes through
 * the leaf services (the app's single open path), while read/save wrap raw I/O
 * for the cell editor.
 */
export function useNoteActions() {
  const services = useViewServices();

  const resolveMode = useCallback(
    (eventOrMode?: MouseEvent | ReactMouseEvent | LeafMode) => {
      const captured = pendingClick;
      pendingClick = null;
      return resolveClickMode(eventOrMode) ?? captured?.mode ?? "current";
    },
    [],
  );

  const openNote = useCallback(
    (path: string, eventOrMode?: MouseEvent | ReactMouseEvent | LeafMode) => {
      const mode = resolveMode(eventOrMode);
      void services.openNote(path, { mode });
    },
    [services, resolveMode],
  );

  /** Open a row, landing on its task line for task rows (`path#line`). */
  const openRow = useCallback(
    (row: BaseRow, eventOrMode?: MouseEvent | ReactMouseEvent | LeafMode) => {
      const mode = resolveMode(eventOrMode);
      const line = lineFromRowId(row);
      void services.openNote(row.path, line ? { mode, line } : { mode });
    },
    [services, resolveMode],
  );

  const readNote = useCallback(
    (path: string) =>
      (services.endpoints ?? getViewEndpoints()).queries
        .open_note({ path })
        .then(expectSuccess),
    [services],
  );

  const saveNote = useCallback(
    (path: string, content: string) =>
      (services.endpoints ?? getViewEndpoints()).queries
        .save_note({ path, content })
        .then(expectSuccess),
    [services],
  );

  return { openNote, openRow, readNote, saveNote };
}
