import { useCallback } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { expectSuccess, queries } from "@workspace/platform";
import {
  folderUriFor,
  isFolderUri,
  leafModeForEvent,
  type LeafMode,
} from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { lineFromRowId } from "../lib/rowIdentity";
import type { BaseRow } from "../types";

export interface BasesNoteScope {
  tabId: string;
  folderPaths: ReadonlySet<string>;
}

interface PendingBasesClick extends BasesNoteScope {
  mode: LeafMode | undefined;
}

let pendingClick: PendingBasesClick | null = null;

/** Record the active Bases tab and modifier keys during click capture so leaf bodies
 *  that omit the click event still preserve Cmd/Ctrl + click and in-place folder routing. */
export function captureBasesClick(
  tabId: string,
  folderPaths: ReadonlySet<string>,
  event: MouseEvent,
): void {
  pendingClick = {
    tabId,
    folderPaths,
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
 * The only place Bases talks to notes and folders: `openNote` routes through
 * the leaf services (the app's single open path), while read/save wrap raw I/O
 * for the cell editor.
 */
export function useNoteActions(scope?: BasesNoteScope) {
  const services = useViewServices();

  const resolveMode = useCallback(
    (eventOrMode?: MouseEvent | ReactMouseEvent | LeafMode) => {
      const captured = pendingClick;
      pendingClick = null;
      const resolvedScope = scope ?? captured;
      const mode = resolveClickMode(eventOrMode) ?? captured?.mode ?? "current";
      return { mode, resolvedScope };
    },
    [scope],
  );

  const openFolderPath = useCallback(
    (path: string, mode: LeafMode, resolvedScope: BasesNoteScope | null | undefined) => {
      const folderUri = folderUriFor(path);
      void services.openNote(
        folderUri,
        mode === "current" && resolvedScope?.tabId
          ? { mode: "current", sourceTabId: resolvedScope.tabId }
          : { mode },
      );
    },
    [services],
  );

  const openNote = useCallback(
    (
      path: string,
      eventOrMode?: MouseEvent | ReactMouseEvent | LeafMode,
    ) => {
      const { mode, resolvedScope } = resolveMode(eventOrMode);
      const isFolder =
        isFolderUri(path) || Boolean(resolvedScope?.folderPaths.has(path));
      if (isFolder) {
        openFolderPath(path, mode, resolvedScope);
        return;
      }
      void services.openNote(path, { mode });
    },
    [services, resolveMode, openFolderPath],
  );

  /** Open a row, landing on its task line for task rows (`path#line`). */
  const openRow = useCallback(
    (row: BaseRow, eventOrMode?: MouseEvent | ReactMouseEvent | LeafMode) => {
      const { mode, resolvedScope } = resolveMode(eventOrMode);
      const isFolder =
        Boolean(row.is_folder) ||
        isFolderUri(row.path) ||
        Boolean(resolvedScope?.folderPaths.has(row.path));
      if (isFolder) {
        openFolderPath(row.path, mode, resolvedScope);
        return;
      }
      const line = lineFromRowId(row);
      void services.openNote(row.path, line ? { mode, line } : { mode });
    },
    [services, resolveMode, openFolderPath],
  );

  const readNote = useCallback((path: string) => {
    return queries.open_note({ path }).then(expectSuccess);
  }, []);

  const saveNote = useCallback((path: string, content: string) => {
    return queries.save_note({ path, content }).then(expectSuccess);
  }, []);

  return { openNote, openRow, readNote, saveNote };
}
