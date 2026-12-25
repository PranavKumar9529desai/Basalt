import {
  mutateBaseProperties,
  type BodyTagsReadOnlyNote,
  type MutateBasePropertiesResult,
  type NotePropertyMutation,
  type PropertyUndoPayload,
} from "./commands";
import type { BaseCellValue } from "../types";

export const MAX_PROPERTY_UNDO_DEPTH = 50;

export interface OpenTabSyncServices {
  getOpenTabPaths?: () => Set<string>;
  flushNoteIfDirty?: (path: string) => Promise<void>;
  reloadNote?: (path: string) => void;
}

function getAffectedOpenPaths(
  mutatedPaths: readonly string[],
  services: OpenTabSyncServices,
): string[] {
  const openPaths = services.getOpenTabPaths?.();
  if (!openPaths || openPaths.size === 0) return [];
  return Array.from(new Set(mutatedPaths)).filter((path) =>
    openPaths.has(path),
  );
}

async function flushAffectedOpenTabs(
  mutatedPaths: readonly string[],
  services: OpenTabSyncServices,
): Promise<void> {
  if (!services.flushNoteIfDirty) return;
  const affected = getAffectedOpenPaths(mutatedPaths, services);
  if (affected.length === 0) return;
  await Promise.all(affected.map((path) => services.flushNoteIfDirty?.(path)));
}

export function reloadAffectedOpenTabs(
  mutatedPaths: readonly string[],
  services: OpenTabSyncServices,
): void {
  if (!services.reloadNote) return;
  for (const path of getAffectedOpenPaths(mutatedPaths, services))
    services.reloadNote(path);
}

export function cellValuesEqual(
  a: BaseCellValue | null | undefined,
  b: BaseCellValue | null | undefined,
): boolean {
  const normalize = (
    value: BaseCellValue | null | undefined,
  ): BaseCellValue | null =>
    value == null || value.type === "null"
      ? null
      : value.type === "list"
        ? { ...value, items: value.items.map(normalize) as BaseCellValue[] }
        : value;
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

export async function callMutateBaseProperties(
  mutations: NotePropertyMutation[],
  services: OpenTabSyncServices,
): Promise<MutateBasePropertiesResult> {
  await flushAffectedOpenTabs(
    mutations.map((entry) => entry.path),
    services,
  );
  return mutateBaseProperties({ mutations });
}

export interface MutableRef<T> {
  current: T;
}

export function recordUndoEntries(
  undoStackRef: MutableRef<PropertyUndoPayload[][]>,
  redoStackRef: MutableRef<PropertyUndoPayload[][]>,
  entries: PropertyUndoPayload[],
  syncStackCounts: () => void,
): void {
  if (entries.length === 0) return;
  undoStackRef.current = [
    ...undoStackRef.current.slice(-(MAX_PROPERTY_UNDO_DEPTH - 1)),
    entries,
  ];
  redoStackRef.current = [];
  syncStackCounts();
}

export function noteBodyTagsReadOnly(
  notes: readonly BodyTagsReadOnlyNote[],
  onNotice?: (message: string | null) => void,
): void {
  if (notes.length === 0) return;
  const count = notes.length;
  onNotice?.(
    `Updated frontmatter tags (${count} note${count === 1 ? "" : "s"} also contain read-only inline #tags in the note body).`,
  );
}
