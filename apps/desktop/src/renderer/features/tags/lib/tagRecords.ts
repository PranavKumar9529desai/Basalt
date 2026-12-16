import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import { useSyncExternalStore } from "react";
import type { TagRecord } from "../types";

/**
 * Persisted per-tag presentation records (color/pin/display) — user settings
 * in WorkspaceDb, not vault-derived facts, so they are not part of the
 * pull-on-read counts flow. One module snapshot shared by the Tags pane
 * (which writes) and `TagColorStyles` (which renders): components load it
 * through `app.endpoints.queries.get_tag_records` on mount; writes publish the stored
 * row so every surface updates together.
 */

/** A hex color or a `--sat-*` token reference: the value is injected into a
 *  stylesheet, so anything broader would be an injection surface. */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

let snapshot: Record<string, TagRecord> = {};
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
/**
 * True while the snapshot may lag the stored rows (not yet loaded, or reset
 * cleared it). A clean snapshot is authoritative: mounts/reveals skip the
 * read (ADR-0140 §57). Local mutations merge their stored row into the
 * snapshot, keeping a clean snapshot clean.
 */
let dirty = true;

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

/** The fetcher components pass in (bound to the hub endpoint tables). */
export type TagRecordsFetcher = () => Promise<readonly TagRecord[]>;

/**
 * Single-flight load, skipped entirely while the snapshot is clean:
 * concurrent callers share one read, and a clean reload is a no-op —
 * remounts and reveals skip fetching presentation records.
 */
export function loadTagRecords(fetch: TagRecordsFetcher): Promise<void> {
  if (inFlight) return inFlight;
  if (!dirty) return Promise.resolve();
  const run = fetch()
    .then((rows) => {
      dirty = false;
      publish(normalizeRows(rows));
    })
    .catch((error: unknown) => {
      // Stay dirty so the next mount/reveal retries the read.
      console.error("[tags] get_tag_records failed:", error);
    });
  inFlight = run;
  void run.finally(() => {
    if (inFlight === run) inFlight = null;
  });
  return run;
}

/** Clear the snapshot and mark it dirty (vault reset); next load refetches. */
export function resetTagRecords(): void {
  inFlight = null;
  dirty = true;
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
  const stored = await getViewEndpoints()
    .queries.set_tag_record({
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
  const stored = await getViewEndpoints()
    .queries.set_tag_record({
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
