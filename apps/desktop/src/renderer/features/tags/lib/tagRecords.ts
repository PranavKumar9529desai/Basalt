import { expectSuccess, queries } from "@workspace/platform";
import { useSyncExternalStore } from "react";
import type { TagRecord } from "../types";

/**
 * Persisted per-tag presentation records (color/pin/display) — user settings
 * in WorkspaceDb, not vault-derived facts, so they are not part of the
 * pull-on-read counts flow. One module snapshot shared by the Tags pane
 * (which writes) and `TagColorStyles` (which renders): components load it
 * through `app.metadata.getTagRecords` on mount; writes publish the stored
 * row so every surface updates together.
 */

/** A hex color or a `--sat-*` token reference: the value is injected into a
 *  stylesheet, so anything broader would be an injection surface. */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

let snapshot: Record<string, TagRecord> = {};
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;

function publish(next: Record<string, TagRecord>): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

function normalizeRows(rows: readonly TagRecord[]): Record<string, TagRecord> {
  const records: Record<string, TagRecord> = {};
  for (const row of rows) {
    if (row && typeof row.key === "string" && row.key) records[row.key] = row;
  }
  return records;
}

/** The fetcher components pass in (`app.metadata.getTagRecords` bound). */
export type TagRecordsFetcher = () => Promise<readonly TagRecord[]>;

/** Single-flight load; concurrent callers share one read. */
export function loadTagRecords(fetch: TagRecordsFetcher): Promise<void> {
  if (inFlight) return inFlight;
  const run = fetch()
    .then((rows) => {
      publish(normalizeRows(rows));
    })
    .catch((error: unknown) => {
      console.error("[tags] get_tag_records failed:", error);
    });
  inFlight = run;
  void run.finally(() => {
    if (inFlight === run) inFlight = null;
  });
  return run;
}

/** Drop the snapshot (vault switch in tests/boot); next mount reloads. */
export function resetTagRecords(): void {
  inFlight = null;
  publish({});
}

function mergeRecord(record: TagRecord): void {
  publish({ ...snapshot, [record.key]: record });
}

export async function setTagRecordColor(
  key: string,
  color: string | null,
): Promise<void> {
  if (color !== null && !SAFE_COLOR.test(color)) return;
  mergeRecord({ ...snapshot[key], key, color });
  const stored = await queries
    .set_tag_record({
      key,
      color,
      display: null,
      description: null,
      pinned: undefined,
    })
    .then(expectSuccess);
  mergeRecord(stored as TagRecord);
}

export async function toggleTagRecordPinned(key: string): Promise<void> {
  const pinned = !snapshot[key]?.pinned;
  mergeRecord({ ...snapshot[key], key, pinned });
  const stored = await queries
    .set_tag_record({
      key,
      pinned,
      color: null,
      display: null,
      description: null,
    })
    .then(expectSuccess);
  mergeRecord(stored as TagRecord);
}

/** Reactive read of the shared records snapshot. */
export function useTagRecords(): Record<string, TagRecord> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => snapshot,
    () => snapshot,
  );
}
