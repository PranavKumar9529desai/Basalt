import {
  EMPTY_RAIL_SNAPSHOT,
  type DocumentItemScan,
  type RailActiveContext,
  type RailGroup,
  type RailItem,
  type RailProvider,
  type RailSnapshot,
} from "./types";

interface CollectedItem {
  readonly item: RailItem;
  readonly providerIndex: number;
  readonly itemIndex: number;
}

function bySourceOrder(a: CollectedItem, b: CollectedItem): number {
  const aLine = a.item.anchor?.line ?? Number.MAX_SAFE_INTEGER;
  const bLine = b.item.anchor?.line ?? Number.MAX_SAFE_INTEGER;
  return (
    aLine - bLine ||
    a.providerIndex - b.providerIndex ||
    a.itemIndex - b.itemIndex
  );
}

function collect(
  provider: RailProvider,
  providerIndex: number,
  context: { text: string; items: DocumentItemScan["items"] },
): CollectedItem[] {
  try {
    return provider.collect(context).map((item, itemIndex) => ({
      item,
      providerIndex,
      itemIndex,
    }));
  } catch {
    return [];
  }
}

function ordered(items: CollectedItem[]): RailItem[] {
  return [...items].sort(bySourceOrder).map((entry) => entry.item);
}

/**
 * Pure snapshot builder: run the visible providers over one document scan and
 * merge ungrouped providers into one source-ordered outline stream, with
 * optional providers grouped into ordered sections. A failed provider or an
 * unavailable scan degrades to the remaining/empty items.
 */
export function buildRailSnapshot(
  providers: readonly RailProvider[],
  scan: DocumentItemScan,
  text: string,
): RailSnapshot {
  const context = { text, items: scan?.items ?? [] };
  const stream: CollectedItem[] = [];
  const sections = new Map<
    string,
    {
      label: string;
      order: number;
      items: CollectedItem[];
    }
  >();

  providers.forEach((provider, providerIndex) => {
    if (provider.defaultVisible === false) return;
    const entries = collect(provider, providerIndex, context);
    if (entries.length === 0) return;
    const section = provider.section;
    if (!section) {
      stream.push(...entries);
      return;
    }
    const bucket = sections.get(section.id) ?? {
      label: section.label,
      order: section.order ?? provider.order ?? 0,
      items: [],
    };
    bucket.items.push(...entries);
    sections.set(section.id, bucket);
  });

  const groups: RailGroup[] = [];
  const streamItems = ordered(stream);
  if (streamItems.length > 0) {
    groups.push({ id: "", label: null, items: streamItems });
  }
  const sectionGroups = [...sections.entries()]
    .map(([id, section]) => ({
      id,
      label: section.label,
      order: section.order,
      items: ordered(section.items),
    }))
    .filter((group) => group.items.length > 0)
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.id.localeCompare(b.id),
    );
  for (const group of sectionGroups) {
    groups.push({ id: group.id, label: group.label, items: group.items });
  }
  return groups.length === 0
    ? EMPTY_RAIL_SNAPSHOT
    : { groups, activeItemId: null };
}

/** All items in their published display order. */
export function railItemsOf(snapshot: RailSnapshot): RailItem[] {
  return snapshot.groups.flatMap((group) => group.items);
}

/** True when an item's heading line is inside the visible line range. */
export function railItemVisible(
  item: RailItem,
  visibleFrom: number,
  visibleTo: number,
): boolean {
  const line = item.anchor?.line;
  return line !== undefined && line !== null && line >= visibleFrom && line <= visibleTo;
}

/**
 * One-way active-section resolver:
 *
 * 1. A rail-activated item stays active while its heading is visible.
 * 2. At the bottom of a scrollable document the last item is active, so short
 *    trailing sections can still be reached.
 * 3. Otherwise the last anchored item at or before the reading-anchor line;
 *    before the first heading (frontmatter/title/intro) there is no active item.
 */
export function resolveActiveRailItem(
  items: readonly RailItem[],
  context: RailActiveContext,
): string | null {
  if (context.pinnedItemId) {
    const pinned = items.find((item) => item.id === context.pinnedItemId);
    if (
      pinned &&
      railItemVisible(pinned, context.visibleFrom, context.visibleTo)
    ) {
      return pinned.id;
    }
  }
  if (context.atBottom && items.length > 0) {
    const last = items[items.length - 1];
    if (last.anchor?.line !== null && last.anchor?.line !== undefined) {
      return last.id;
    }
  }
  let active: string | null = null;
  let activeLine = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    const line = item.anchor?.line;
    if (line === undefined || line === null) continue;
    if (line <= context.anchorLine && line >= activeLine) {
      active = item.id;
      activeLine = line;
    }
  }
  return active;
}
