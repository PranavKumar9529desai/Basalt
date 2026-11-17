import { invoke } from "@workspace/platform";
import { create } from "zustand";
import type { TagRecord } from "./types";

interface TagRecordsState {
  /** Canonical key → record. Empty until the first load settles. */
  records: Record<string, TagRecord>;
  load: () => Promise<void>;
  setColor: (key: string, color: string | null) => Promise<void>;
  togglePinned: (key: string) => Promise<void>;
}

/** A hex color or a `--sat-*` token reference: the value is injected into a
 *  stylesheet, so anything broader would be an injection surface. */
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|var\(--sat-[a-z0-9-]+\))$/;

function merge(
  records: Record<string, TagRecord>,
  next: TagRecord,
): Record<string, TagRecord> {
  return { ...records, [next.key]: next };
}

export const useTagRecordsStore = create<TagRecordsState>((set, get) => ({
  records: {},
  load: async () => {
    const rows = await invoke<TagRecord[]>("get_tag_records");
    const records: Record<string, TagRecord> = {};
    for (const row of rows) records[row.key] = row;
    set({ records });
  },
  setColor: async (key, color) => {
    if (color !== null && !SAFE_COLOR.test(color)) return;
    const current = get().records[key];
    set({ records: merge(get().records, { ...current, key, color }) });
    const stored = await invoke<TagRecord>("set_tag_record", { key, color });
    set({ records: merge(get().records, stored) });
  },
  togglePinned: async (key) => {
    const pinned = !get().records[key]?.pinned;
    set({ records: merge(get().records, { ...get().records[key], key, pinned }) });
    const stored = await invoke<TagRecord>("set_tag_record", { key, pinned });
    set({ records: merge(get().records, stored) });
  },
}));
