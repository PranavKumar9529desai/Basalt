import type { BaseGroup, BaseRow } from "../types";
import { rowKey } from "./rowIdentity";

/**
 * One contiguous run of flat row indices belonging to a single group.
 * Flat indices count rows only; a group's header is a visual slot derived
 * from the segment, so headers sit outside the flat index space that the
 * sparse window, keyboard, and clipboard share across every layout.
 */
export interface GroupSegment {
  group: BaseGroup | null;
  flatStart: number;
  count: number;
}

/**
 * Segments from server group counts when they sum to the flat total.
 * Counts describe the full result, so segment boundaries are known before
 * the rows in them load. Returns `null` when the counts fall short of
 * the total, where a loaded-rows derivation is the honest fallback.
 */
export function groupSegments(
  groups: readonly BaseGroup[],
  totalCount: number,
): GroupSegment[] | null {
  const total = Math.max(0, Math.floor(totalCount));
  if (groups.length === 0) return [{ group: null, flatStart: 0, count: total }];
  let flatStart = 0;
  const segments: GroupSegment[] = [];
  for (const group of groups) {
    const count = Math.max(0, Math.floor(group.count));
    segments.push({ group, flatStart, count });
    flatStart += count;
  }
  return flatStart === total ? segments : null;
}

/**
 * Segments from contiguous group runs in `rows` (dense loaded order, or a
 * sparse array's loaded rows in flat order). The fallback for results
 * whose group counts a caller cannot reconcile with the flat total.
 */
export function segmentsFromLoadedRows(
  rows: readonly BaseRow[],
  groups: readonly BaseGroup[],
): GroupSegment[] {
  if (rows.length === 0) return [];
  if (groups.length === 0)
    return [{ group: null, flatStart: 0, count: rows.length }];
  const byId = new Map(groups.map((group) => [group.id, group]));
  const segments: GroupSegment[] = [];
  let flatStart = 0;
  let runGroup: string | null | undefined;
  for (const row of rows) {
    if (segments.length === 0 || row.group !== runGroup) {
      const id = row.group ?? "";
      const fallback: BaseGroup = {
        id,
        label: id || "(Empty)",
        count: 0,
        key: { type: "null" } as BaseGroup["key"],
      };
      const known = byId.get(id);
      segments.push({ group: known ?? fallback, flatStart, count: 0 });
      runGroup = row.group;
    }
    const segment = segments[segments.length - 1]!;
    segment.count += 1;
    if (!byId.has(segment.group!.id))
      segment.group = { ...segment.group!, count: segment.count };
    flatStart += 1;
  }
  return segments;
}

export type VisualSlot =
  | { kind: "header"; group: BaseGroup; segmentIndex: number }
  | { kind: "row"; flatIndex: number; segmentIndex: number };

function segmentHeaderSlots(
  segment: GroupSegment,
  includeEmptyHeaders: boolean,
): number {
  if (!segment.group) return 0;
  return includeEmptyHeaders || segment.count > 0 ? 1 : 0;
}

/** Visual slot count (headers plus flat rows) for a segment list. */
export function visualCountForSegments(
  segments: readonly GroupSegment[],
  includeEmptyHeaders: boolean,
): number {
  let total = 0;
  for (const segment of segments) {
    total += segmentHeaderSlots(segment, includeEmptyHeaders) + segment.count;
  }
  return total;
}

/** Visual item at `visualIndex`, or `undefined` outside the visual space. */
export function visualSlotAt(
  visualIndex: number,
  segments: readonly GroupSegment[],
  includeEmptyHeaders: boolean,
): VisualSlot | undefined {
  if (visualIndex < 0) return undefined;
  let offset = visualIndex;
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
    const segment = segments[segmentIndex]!;
    const headerSlots = segmentHeaderSlots(segment, includeEmptyHeaders);
    if (offset < headerSlots) {
      return { kind: "header", group: segment.group!, segmentIndex };
    }
    offset -= headerSlots;
    if (offset < segment.count) {
      return {
        kind: "row",
        flatIndex: segment.flatStart + offset,
        segmentIndex,
      };
    }
    offset -= segment.count;
  }
  return undefined;
}

/** Visual index of a flat row index, or `undefined` outside the flat space. */
export function flatToVisualIndex(
  flatIndex: number,
  segments: readonly GroupSegment[],
  includeEmptyHeaders: boolean,
): number | undefined {
  if (flatIndex < 0) return undefined;
  let visualBase = 0;
  for (const segment of segments) {
    const headerSlots = segmentHeaderSlots(segment, includeEmptyHeaders);
    if (flatIndex < segment.flatStart + segment.count) {
      if (flatIndex < segment.flatStart) return undefined;
      return visualBase + headerSlots + (flatIndex - segment.flatStart);
    }
    visualBase += headerSlots + segment.count;
  }
  return undefined;
}

/** Loaded flat index by row identity. Unloaded slots contribute nothing. */
export function buildRowKeyIndex(
  sparseRows: readonly (BaseRow | undefined)[],
): Map<string, number> {
  const indexByKey = new Map<string, number>();
  for (let index = 0; index < sparseRows.length; index++) {
    const row = sparseRows[index];
    if (row) indexByKey.set(rowKey(row), index);
  }
  return indexByKey;
}

/**
 * Where the row at `flatIndex` in `previousRows` sits in the next index
 * map: its new flat index, `undefined` when the previous slot was
 * unloaded (no identity to follow), and `null` when the row is absent
 * from the next loaded set.
 */
export function remapFlatIndexByRowKey(
  previousRows: readonly (BaseRow | undefined)[],
  nextIndexByKey: ReadonlyMap<string, number>,
  flatIndex: number,
): number | null | undefined {
  const previousRow = previousRows[flatIndex];
  if (!previousRow) return undefined;
  return nextIndexByKey.get(rowKey(previousRow)) ?? null;
}
