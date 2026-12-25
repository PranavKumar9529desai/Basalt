import { leafModeForEvent, type LeafMode } from "@workspace/utils";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints, getViewServices } from "@workspace/views";
import { lineFromRowId } from "./rowIdentity";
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

export type NoteClickInput =
  | MouseEvent
  | { readonly nativeEvent: MouseEvent }
  | LeafMode
  | undefined;

function resolveClickMode(eventOrMode?: NoteClickInput): LeafMode | undefined {
  if (typeof eventOrMode === "string") return eventOrMode;
  if (!eventOrMode) return undefined;
  const native =
    "nativeEvent" in eventOrMode ? eventOrMode.nativeEvent : eventOrMode;
  return leafModeForEvent(native) ?? undefined;
}

function resolveMode(eventOrMode?: NoteClickInput): LeafMode {
  const captured = pendingClick;
  pendingClick = null;
  return resolveClickMode(eventOrMode) ?? captured?.mode ?? "current";
}

/** Open a note through the installed view services (the app's single open path). */
export function openBasesNote(path: string, eventOrMode?: NoteClickInput): void {
  const services = getViewServices();
  if (!services) return;
  void services.openNote(path, { mode: resolveMode(eventOrMode) });
}

/** Open a row, landing on its task line for task rows (`path#line`). */
export function openBasesRow(row: BaseRow, eventOrMode?: NoteClickInput): void {
  const services = getViewServices();
  if (!services) return;
  const mode = resolveMode(eventOrMode);
  const line = lineFromRowId(row);
  void services.openNote(row.path, line ? { mode, line } : { mode });
}

export function readBasesNote(path: string) {
  const services = getViewServices();
  return (services?.endpoints ?? getViewEndpoints()).queries
    .open_note({ path })
    .then(expectSuccess);
}

export function saveBasesNote(path: string, content: string) {
  const services = getViewServices();
  return (services?.endpoints ?? getViewEndpoints()).queries
    .save_note({ path, content })
    .then(expectSuccess);
}
