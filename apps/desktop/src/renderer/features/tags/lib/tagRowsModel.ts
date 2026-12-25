/**
 * Pure row derivation for the Tags pane (port of the useMemo chain removed
 * from the React view, ADR-0151): sorting, scope filtering, pinned shelf,
 * nested tree flattening, and expandable-node collection.
 */
import type { TagEntry, TagRecord } from "../types";
import {
  buildTagTree,
  collectExpandableTags,
  flattenTree,
  makeHasNestedTag,
  sortTagEntries,
  type TagNode,
  type TagTreeSortOrder,
} from "./tagTree";

export interface TagSectionRow {
  kind: "section";
  id: string;
  label: string;
  /** The pinned shelf folds; the plain section label does not. */
  foldable?: boolean;
  collapsed?: boolean;
}

export interface TagItemRow {
  kind: "tag";
  node: TagNode;
  depth: number;
  collapsible: boolean;
  collapsed: boolean;
  /** Lifted into the Pinned shelf: full-path label, no tree position. */
  pinned: boolean;
  /** A group scope lists the notes of its subtags too. */
  includeDescendants: boolean;
}

export type TagRow = TagSectionRow | TagItemRow;

export interface TagRowsModelInput {
  readonly tags: TagEntry[] | null;
  readonly records: Record<string, TagRecord>;
  readonly filter: string;
  readonly singletonOnly: boolean;
  readonly sortOrder: TagTreeSortOrder;
  readonly collapsed: ReadonlySet<string>;
  readonly showNested: boolean;
  readonly pinnedCollapsed: boolean;
}

export interface TagRowsModelResult {
  readonly rows: TagRow[];
  readonly expandableTags: string[];
}

export function buildTagRowsModel(input: TagRowsModelInput): TagRowsModelResult {
  const sortedTags = input.tags
    ? sortTagEntries(input.tags, input.sortOrder)
    : [];
  const q = input.filter.trim().toLowerCase();
  const matches = q
    ? sortedTags.filter((entry) => entry.tag.toLowerCase().includes(q))
    : sortedTags;
  const scopedTags = input.singletonOnly
    ? matches.filter((entry) => entry.count === 1)
    : matches;
  const showShelves = !q && !input.singletonOnly;
  const pinnedEntries = showShelves
    ? scopedTags.filter((entry) => input.records[entry.tag]?.pinned === true)
    : [];
  const treeEntries = showShelves
    ? scopedTags.filter((entry) => input.records[entry.tag]?.pinned !== true)
    : scopedTags;
  const roots = buildTagTree(treeEntries, input.sortOrder);
  const hasNestedTag = makeHasNestedTag(
    new Set(sortedTags.map((entry) => entry.tag)),
  );

  const pinnedRows: TagItemRow[] = pinnedEntries.map((entry) => ({
    kind: "tag",
    node: {
      full: entry.tag,
      leaf: entry.tag,
      count: entry.recursive,
      entry,
      children: [],
    },
    depth: 0,
    collapsible: false,
    collapsed: false,
    pinned: true,
    includeDescendants: hasNestedTag(entry.tag),
  }));

  const treeRows: TagItemRow[] = input.showNested
    ? flattenTree(roots, new Set(input.collapsed), q).map((row) => ({
        kind: "tag",
        ...row,
        pinned: false,
        includeDescendants: row.collapsible,
      }))
    : treeEntries.map((entry) => ({
        kind: "tag",
        node: {
          full: entry.tag,
          leaf: entry.tag,
          count: entry.recursive,
          entry,
          children: [],
        },
        depth: 0,
        collapsible: false,
        collapsed: false,
        pinned: false,
        includeDescendants: hasNestedTag(entry.tag),
      }));

  const rows: TagRow[] = [];
  if (pinnedRows.length > 0) {
    rows.push({
      kind: "section",
      id: "pinned",
      label: "Pinned",
      foldable: true,
      collapsed: input.pinnedCollapsed,
    });
    if (!input.pinnedCollapsed) rows.push(...pinnedRows);
    if (treeRows.length > 0) {
      rows.push({ kind: "section", id: "all", label: "All tags" });
    }
  }
  rows.push(...treeRows);

  return {
    rows,
    expandableTags: collectExpandableTags(roots),
  };
}
