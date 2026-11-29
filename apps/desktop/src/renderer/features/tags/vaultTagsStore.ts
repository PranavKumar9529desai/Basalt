/**
 * Vault-derived tag counts for the Tags pane.
 *
 * The host owns the projection (`get_tag_counts`); this store only holds the
 * last read and re-derives on a change batch that can affect tags. Link
 * changes cover tag edits too: a frontmatter/inline tag change is a link
 * change in the journal contract, and `truncated` means the batch can no
 * longer tell us what changed, so both paths refetch.
 */
import { expectSuccess, queries } from "@workspace/platform";
import { RunOnceScheduler } from "@workspace/utils";
import { create } from "zustand";
import type { TagEntry, TagRecord } from "./types";

const RELOAD_DEBOUNCE_MS = 100;

/** A hex color or a `--sat-*` token reference: the value is injected into a
 *  stylesheet, so anything broader would be an injection surface. */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

function mergeRecord(
  records: Record<string, TagRecord>,
  next: TagRecord,
): Record<string, TagRecord> {
  return { ...records, [next.key]: next };
}

/**
 * The batch fields this store reads. Structurally compatible with the shared
 * `VaultChangeBatchView`; declared here because features may not import
 * `shared/` (basalt/no-upward-layer-imports).
 */
export interface VaultTagsChangeBatch {
  generation: number;
  truncated: boolean;
  needsLinkRefresh: boolean;
}

interface VaultTagsState {
  counts: TagEntry[] | null;
  loading: boolean;
  /** The displayed counts predate a change batch; a reload is scheduled. */
  stale: boolean;
  error: string | null;
  /** Canonical tag key -> color/pin record (vault settings projection). */
  records: Record<string, TagRecord>;
  load: () => Promise<void>;
  loadRecords: () => Promise<void>;
  setColor: (key: string, color: string | null) => Promise<void>;
  togglePinned: (key: string) => Promise<void>;
  apply: (batch: VaultTagsChangeBatch) => void;
  reset: () => void;
}

/** Vault generation the held counts belong to; null before the first batch. */
let generation: number | null = null;
/** Bumped by `reset`; a load that started under an older epoch cannot publish. */
let epoch = 0;
let inFlight = false;
/** Epoch of a caller that arrived mid-flight; only that epoch may reload. */
let pendingEpoch: number | null = null;

const reloadScheduler = new RunOnceScheduler(() => {
  void useVaultTagsStore.getState().load();
}, RELOAD_DEBOUNCE_MS);

export const useVaultTagsStore = create<VaultTagsState>()((set, get) => ({
  counts: null,
  loading: false,
  stale: false,
  error: null,
  records: {},

  loadRecords: async () => {
    const rows = await queries.get_tag_records().then(expectSuccess);
    const records: Record<string, TagRecord> = {};
    for (const row of rows) records[row.key] = row;
    set({ records });
  },

  setColor: async (key, color) => {
    if (color !== null && !SAFE_COLOR.test(color)) return;
    const current = get().records[key];
    set({ records: mergeRecord(get().records, { ...current, key, color }) });
    const stored = await queries
      .set_tag_record({
        key,
        color,
        display: null,
        description: null,
        pinned: undefined,
      })
      .then(expectSuccess);
    set({ records: mergeRecord(get().records, stored) });
  },

  togglePinned: async (key) => {
    const pinned = !get().records[key]?.pinned;
    set({
      records: mergeRecord(get().records, {
        ...get().records[key],
        key,
        pinned,
      }),
    });
    const stored = await queries
      .set_tag_record({
        key,
        pinned,
        color: null,
        display: null,
        description: null,
      })
      .then(expectSuccess);
    set({ records: mergeRecord(get().records, stored) });
  },

  load: async () => {
    // One IPC at a time; a request that arrives mid-flight leaves one trailing
    // reload rather than queueing an unbounded series of identical reads.
    if (inFlight) {
      pendingEpoch = epoch;
      return;
    }
    const requestEpoch = epoch;
    inFlight = true;
    set({ loading: true });
    let next: TagEntry[] | null = null;
    try {
      next = (await queries.get_tag_counts().then(expectSuccess)).map(
        (row) => ({
          tag: row.tag,
          count: Number(row.count),
          recursive: Number(row.recursive),
        }),
      );
    } catch (error) {
      console.error("[tags] get_tag_counts failed:", error);
      if (requestEpoch === epoch) set({ error: "Could not load tags." });
    } finally {
      inFlight = false;
      if (requestEpoch === epoch) {
        if (next) {
          set({ counts: next, loading: false, stale: false, error: null });
        } else {
          set({ loading: false });
        }
      }
      if (pendingEpoch !== null) {
        // A reset between the request and this settle drops the queued reload
        // unless the reload itself was requested after the reset.
        const shouldReload = pendingEpoch === epoch;
        pendingEpoch = null;
        if (shouldReload) void get().load();
      }
    }
  },

  apply: (batch) => {
    const generationChanged =
      generation !== null && batch.generation !== generation;
    generation = batch.generation;

    if (generationChanged) {
      // A new vault generation invalidates every held row, not just the
      // flagged families: drop the projection and pull a fresh one.
      get().reset();
      generation = batch.generation;
      void get().load();
      return;
    }

    if (batch.truncated || batch.needsLinkRefresh) {
      set({ stale: true });
      reloadScheduler.schedule();
    }
  },

  reset: () => {
    reloadScheduler.cancel();
    set({ error: null });
    epoch += 1;
    pendingEpoch = null;
    generation = null;
    set({ counts: null, records: {}, loading: false, stale: false });
  },
}));
