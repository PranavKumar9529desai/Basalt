import { expectSuccess } from "@workspace/platform";
import { signal, type ReadonlySignal } from "@workspace/utils";
import { getViewEndpoints } from "@workspace/views";
import type { TagRecord } from "../types";

/**
 * A hex color or a `--sat-*` token reference: the value is injected into a
 * stylesheet, so anything broader would be an injection surface.
 */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

/** The fetcher components pass in (bound to the hub endpoint tables). */
export type TagRecordsFetcher = () => Promise<readonly TagRecord[]>;

export interface SetTagRecordArgs {
  key: string;
  color?: string | null;
  display?: string | null;
  description?: string | null;
  pinned?: boolean;
}

export interface TagRecordQueriesPort {
  setTagRecord(args: SetTagRecordArgs): Promise<TagRecord>;
}

function defaultQueries(): TagRecordQueriesPort {
  return {
    setTagRecord: (args) =>
      getViewEndpoints().queries
        .set_tag_record(args)
        .then(expectSuccess) as Promise<TagRecord>,
  };
}

function normalizeRows(rows: readonly TagRecord[]): Record<string, TagRecord> {
  const records: Record<string, TagRecord> = {};
  for (const row of rows) {
    if (row && typeof row.key === "string" && row.key) records[row.key] = row;
  }
  return records;
}

/**
 * Pure tag-record controller (ADR-0140 §57): persisted presentation rows,
 * dirty/single-flight load bookkeeping, optimistic write merge, and
 * generation-fenced snapshot resets. Bound per vault runtime; tests can inject
 * the write endpoint.
 */
export class TagRecordsController {
  private readonly recordsSignal = signal<Record<string, TagRecord>>({});
  readonly records: ReadonlySignal<Record<string, TagRecord>> =
    this.recordsSignal;
  private inFlight: Promise<void> | null = null;
  private dirty = true;
  private disposed = false;
  private generation = 0;

  constructor(
    private readonly queries: () => TagRecordQueriesPort = defaultQueries,
  ) {}

  getSnapshot(): Record<string, TagRecord> {
    return this.recordsSignal.get();
  }

  subscribe(listener: () => void): () => void {
    if (this.disposed) return () => {};
    return this.recordsSignal.subscribe(listener);
  }

  private publish(next: Record<string, TagRecord>): void {
    if (this.disposed) return;
    this.recordsSignal.set(next);
  }

  private mergeRecord(record: TagRecord): void {
    this.publish({ ...this.recordsSignal.get(), [record.key]: record });
  }

  /**
   * Single-flight load, skipped entirely while the snapshot is clean:
   * concurrent callers share one read, and a clean reload is a no-op —
   * remounts and reveals skip fetching presentation records.
   */
  load(fetch: TagRecordsFetcher): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.inFlight) return this.inFlight;
    if (!this.dirty) return Promise.resolve();
    const generation = this.generation;
    const run = fetch()
      .then((rows) => {
        if (this.disposed || this.generation !== generation) return;
        this.dirty = false;
        this.publish(normalizeRows(rows));
      })
      .catch((error: unknown) => {
        if (this.disposed || this.generation !== generation) return;
        // Stay dirty so the next mount/reveal retries the read.
        console.error("[tags] get_tag_records failed:", error);
      });
    this.inFlight = run;
    void run.finally(() => {
      if (this.inFlight === run) this.inFlight = null;
    });
    return run;
  }

  /** Clear the snapshot and mark it dirty (vault reset); next load refetches. */
  reset(): void {
    if (this.disposed) return;
    this.generation += 1;
    this.inFlight = null;
    this.dirty = true;
    this.publish({});
  }

  async setColor(key: string, color: string | null): Promise<void> {
    if (this.disposed) return;
    if (color !== null && !SAFE_COLOR.test(color)) return;
    const generation = this.generation;
    this.mergeRecord({ ...this.recordsSignal.get()[key], key, color });
    const stored = await this.queries().setTagRecord({
      key,
      color,
      display: null,
      description: null,
      pinned: undefined,
    });
    if (this.disposed || this.generation !== generation) return;
    this.mergeRecord(stored);
  }

  async togglePinned(key: string): Promise<void> {
    if (this.disposed) return;
    const generation = this.generation;
    const pinned = !this.recordsSignal.get()[key]?.pinned;
    this.mergeRecord({ ...this.recordsSignal.get()[key], key, pinned });
    const stored = await this.queries().setTagRecord({
      key,
      pinned,
      color: null,
      display: null,
      description: null,
    });
    if (this.disposed || this.generation !== generation) return;
    this.mergeRecord(stored);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.inFlight = null;
    this.dirty = true;
    this.recordsSignal.set({});
  }
}

export function createTagRecordsController(
  queries?: () => TagRecordQueriesPort,
): TagRecordsController {
  return new TagRecordsController(queries);
}
