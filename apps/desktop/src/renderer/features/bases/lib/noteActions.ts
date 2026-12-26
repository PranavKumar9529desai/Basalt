import { leafModeForEvent, type LeafMode } from "@workspace/utils";
import { expectSuccess } from "@workspace/platform";
import { basesServices, requireBasesEndpoints } from "./basesHost";
import {
  getBasesFeatureState,
  type PendingBasesClick,
} from "./basesFeatureState";
import { lineFromRowId } from "./rowIdentity";
import type { BaseRow } from "../types";

export interface BasesNoteScope {
  tabId: string;
}

interface PendingBasesClickState extends BasesNoteScope {
  mode: LeafMode | undefined;
}

/** Record the active Bases tab and modifier keys during click capture so leaf bodies
 *  that omit the click event still preserve Cmd/Ctrl + click. */
export function captureBasesClick(tabId: string, event: MouseEvent): void {
  const state = getBasesFeatureState();
  if (!state) return;
  const captured: PendingBasesClickState = {
    tabId,
    mode: leafModeForEvent(event) ?? undefined,
  };
  state.pendingClick = captured as PendingBasesClick;
  queueMicrotask(() => {
    if (state.pendingClick === captured) state.pendingClick = null;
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
  const state = getBasesFeatureState();
  const captured = state?.pendingClick ?? null;
  if (state) state.pendingClick = null;
  return (
    resolveClickMode(eventOrMode) ??
    (captured as PendingBasesClickState | null)?.mode ??
    "current"
  );
}

/** Open a note through the installed view services (the app's single open path). */
export function openBasesNote(path: string, eventOrMode?: NoteClickInput): void {
  const services = basesServices();
  if (!services) return;
  void services.openNote(path, { mode: resolveMode(eventOrMode) });
}

/** Open a row, landing on its task line for task rows (`path#line`). */
export function openBasesRow(row: BaseRow, eventOrMode?: NoteClickInput): void {
  const services = basesServices();
  if (!services) return;
  const mode = resolveMode(eventOrMode);
  const line = lineFromRowId(row);
  void services.openNote(row.path, line ? { mode, line } : { mode });
}

export function readBasesNote(path: string) {
  return requireBasesEndpoints().queries
    .open_note({ path })
    .then(expectSuccess);
}

export function saveBasesNote(path: string, content: string) {
  return requireBasesEndpoints().queries
    .save_note({ path, content })
    .then(expectSuccess);
}
