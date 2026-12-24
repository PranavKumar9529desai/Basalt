import {
  EMPTY_RAIL_SNAPSHOT,
  type DocumentItemScan,
  type RailActiveContext,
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
  return (
    a.item.anchor.line - b.item.anchor.line ||
    a.providerIndex - b.providerIndex ||
    a.itemIndex - b.itemIndex
  );
}

/**
 * Pure snapshot builder: run the providers over one document scan and merge
 * their items into one source-ordered outline stream. A failed provider or an
 * unavailable scan degrades to the remaining/empty items.
 */
export function buildRailSnapshot(
  providers: readonly RailProvider[],
  scan: DocumentItemScan,
): RailSnapshot {
  const context = { items: scan?.items ?? [] };
  const collected: CollectedItem[] = [];
  providers.forEach((provider, providerIndex) => {
    try {
      provider.collect(context).forEach((item, itemIndex) => {
        collected.push({ item, providerIndex, itemIndex });
      });
    } catch {
      // A broken provider is skipped; the remaining providers still render.
    }
  });
  const items = [...collected]
    .sort(bySourceOrder)
    .map((entry) => entry.item);
  return items.length === 0
    ? EMPTY_RAIL_SNAPSHOT
    : { items, activeItemId: null };
}

/** True when an item's heading line is inside the visible line range. */
export function railItemVisible(
  item: RailItem,
  visibleFrom: number,
  visibleTo: number,
): boolean {
  return item.anchor.line >= visibleFrom && item.anchor.line <= visibleTo;
}

/**
 * One-way active-section resolver:
 *
 * 1. At the bottom of a scrollable document the last item is active, so short
 *    trailing sections can still be reached.
 * 2. Otherwise the last anchored item at or before `anchorLine`; before the
 *    first heading (frontmatter/title/intro) there is no active item.
 */
export function resolveActiveRailItem(
  items: readonly RailItem[],
  context: RailActiveContext,
): string | null {
  if (context.atBottom && items.length > 0) {
    return items[items.length - 1].id;
  }
  let active: string | null = null;
  let activeLine = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    const line = item.anchor.line;
    if (line <= context.anchorLine && line >= activeLine) {
      active = item.id;
      activeLine = line;
    }
  }
  return active;
}
