import { signal, type ReadonlySignal } from "@workspace/utils";
import type { TagRecord } from "../../features/tags/types";

const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

export type TagRecordsFetcher = () => Promise<readonly TagRecord[]>;

export interface TagRecordQueriesPort {
  setTagRecord(args: {
    key: string;
    color?: string | null;
    display?: string | null;
    description?: string | null;
    pinned?: boolean;
  }): Promise<TagRecord>;
}

export interface TagRecordsClient {
  readonly records: ReadonlySignal<Record<string, TagRecord>>;
  getSnapshot(): Record<string, TagRecord>;
  subscribe(listener: () => void): () => void;
  load(fetch: TagRecordsFetcher): Promise<void>;
  setColor(key: string, color: string | null): Promise<void>;
  togglePinned(key: string): Promise<void>;
  reset(): void;
  dispose(): void;
}

function normalizeRows(rows: readonly TagRecord[]): Record<string, TagRecord> {
  const records: Record<string, TagRecord> = {};
  for (const row of rows) {
    if (row && typeof row.key === "string" && row.key) records[row.key] = row;
  }
  return records;
}

/**
 * Vault-scoped tag-records client with Signal subscription and generation-fenced
 * load/write operations. Reset on vault invalidation and dispose on teardown.
 */
export function createTagRecordsClient(options?: {
  queries?: () => TagRecordQueriesPort;
}): TagRecordsClient {
  const recordsSignal = signal<Record<string, TagRecord>>({});
  let inFlight: Promise<void> | null = null;
  let dirty = true;
  let disposed = false;
  let generation = 0;

  const publish = (next: Record<string, TagRecord>) => {
    if (disposed) return;
    recordsSignal.set(next);
  };

  const mergeRecord = (record: TagRecord) => {
    publish({ ...recordsSignal.get(), [record.key]: record });
  };

  return {
    records: recordsSignal,
    getSnapshot: () => recordsSignal.get(),
    subscribe: (listener) =>
      disposed ? () => {} : recordsSignal.subscribe(listener),
    load(fetch) {
      if (disposed) return Promise.resolve();
      if (inFlight) return inFlight;
      if (!dirty) return Promise.resolve();
      const flightGeneration = generation;
      const run = fetch()
        .then((rows) => {
          if (disposed || generation !== flightGeneration) return;
          dirty = false;
          publish(normalizeRows(rows));
        })
        .catch((error: unknown) => {
          if (disposed || generation !== flightGeneration) return;
          console.error("[tags] get_tag_records failed:", error);
        });
      inFlight = run;
      void run.finally(() => {
        if (inFlight === run) inFlight = null;
      });
      return run;
    },
    async setColor(key, color) {
      if (disposed) return;
      if (color !== null && !SAFE_COLOR.test(color)) return;
      const queries = options?.queries;
      if (!queries) return;
      const flightGeneration = generation;
      mergeRecord({ ...recordsSignal.get()[key], key, color });
      const stored = await queries().setTagRecord({
        key,
        color,
        display: null,
        description: null,
        pinned: undefined,
      });
      if (disposed || generation !== flightGeneration) return;
      mergeRecord(stored);
    },
    async togglePinned(key) {
      if (disposed) return;
      const queries = options?.queries;
      if (!queries) return;
      const flightGeneration = generation;
      const pinned = !recordsSignal.get()[key]?.pinned;
      mergeRecord({ ...recordsSignal.get()[key], key, pinned });
      const stored = await queries().setTagRecord({
        key,
        pinned,
        color: null,
        display: null,
        description: null,
      });
      if (disposed || generation !== flightGeneration) return;
      mergeRecord(stored);
    },
    reset() {
      if (disposed) return;
      generation += 1;
      inFlight = null;
      dirty = true;
      publish({});
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation += 1;
      inFlight = null;
      dirty = true;
      recordsSignal.set({});
    },
  };
}
