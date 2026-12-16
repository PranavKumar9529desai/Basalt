import { dirname } from "@workspace/ui";
import type { BacklinkEntry, BacklinkMention } from "../types";

export type BacklinkSort = "name" | "mentions";

/** Mentions shown per expanded note before the "+N more" expander. */
export const MENTION_VISIBLE_CAP = 3;

export interface BacklinksSectionRow {
  kind: "section";
  id: "linked" | "unlinked";
  label: string;
  count: number | null;
  collapsed: boolean;
}

export interface BacklinksFolderRow {
  kind: "folder";
  folder: string;
  label: string;
  count: number;
  collapsed: boolean;
}

export interface BacklinksNoteRow {
  kind: "note";
  entry: BacklinkEntry;
  expanded: boolean;
}

export interface BacklinksMentionRow {
  kind: "mention";
  entry: BacklinkEntry;
  mention: BacklinkMention;
}

export interface BacklinksMoreMentionsRow {
  kind: "more-mentions";
  entry: BacklinkEntry;
  hiddenCount: number;
}

export interface BacklinksHintRow {
  kind: "hint";
  entry: BacklinkEntry;
}

export interface BacklinksEmptyRow {
  kind: "empty";
  message: string;
}

export interface BacklinksUnlinkedRow {
  kind: "unlinked";
  entry: BacklinkEntry;
  mention: BacklinkMention;
}

export type BacklinksRow =
  | BacklinksSectionRow
  | BacklinksFolderRow
  | BacklinksNoteRow
  | BacklinksMentionRow
  | BacklinksMoreMentionsRow
  | BacklinksHintRow
  | BacklinksUnlinkedRow
  | BacklinksEmptyRow;

export function unlinkedMentionCount(entries: BacklinkEntry[]): number {
  return entries.reduce((total, entry) => total + entry.mentions.length, 0);
}

function mentionMatches(mention: BacklinkMention, query: string): boolean {
  return (
    mention.excerpt.toLowerCase().includes(query) ||
    (mention.matchText?.toLowerCase().includes(query) ?? false)
  );
}

function entryNameOrPathMatches(entry: BacklinkEntry, query: string): boolean {
  return (
    entry.name.toLowerCase().includes(query) ||
    entry.path.toLowerCase().includes(query)
  );
}

function entryMentions(entry: BacklinkEntry, query: string): BacklinkMention[] {
  if (!query || entryNameOrPathMatches(entry, query)) return entry.mentions;
  return entry.mentions.filter((mention) => mentionMatches(mention, query));
}

function entryMatches(entry: BacklinkEntry, query: string): boolean {
  return (
    !query ||
    entryNameOrPathMatches(entry, query) ||
    entry.mentions.some((mention) => mentionMatches(mention, query))
  );
}

function byName(a: BacklinkEntry, b: BacklinkEntry): number {
  return a.name.localeCompare(b.name) || a.path.localeCompare(b.path);
}

function sortEntries(entries: BacklinkEntry[], sort: BacklinkSort): BacklinkEntry[] {
  const sorted = [...entries];
  if (sort === "mentions") {
    sorted.sort(
      (a, b) => b.mentions.length - a.mentions.length || byName(a, b),
    );
  } else {
    sorted.sort(byName);
  }
  return sorted;
}

interface BuildBacklinksRowsArgs {
  backlinks: BacklinkEntry[];
  unlinkedMentions: BacklinkEntry[];
  filter: string;
  linkedCollapsed: boolean;
  unlinkedCollapsed: boolean;
  sort?: BacklinkSort;
  collapsedFolders?: ReadonlySet<string>;
  expandedNotes?: ReadonlySet<string>;
  showAllMentions?: ReadonlySet<string>;
}

export function buildBacklinksRows({
  backlinks,
  unlinkedMentions,
  filter,
  linkedCollapsed,
  unlinkedCollapsed,
  sort = "name",
  collapsedFolders,
  expandedNotes,
  showAllMentions,
}: BuildBacklinksRowsArgs): BacklinksRow[] {
  const query = filter.trim().toLowerCase();
  const filtering = query.length > 0;
  const rows: BacklinksRow[] = [];

  const linked = sortEntries(
    backlinks.filter((entry) => entryMatches(entry, query)),
    sort,
  );
  if (linked.length > 0 || !filtering) {
    rows.push({
      kind: "section",
      id: "linked",
      label: "Linked mentions",
      count: linked.length,
      collapsed: linkedCollapsed,
    });
    if (!linkedCollapsed) {
      if (linked.length === 0) {
        rows.push({ kind: "empty", message: "No notes link here yet." });
      }
      const folders = new Map<string, BacklinkEntry[]>();
      for (const entry of linked) {
        const folder = dirname(entry.path);
        const group = folders.get(folder);
        if (group) group.push(entry);
        else folders.set(folder, [entry]);
      }
      const folderNames = [...folders.keys()];
      folderNames.sort((a, b) => {
        if (sort === "mentions") {
          const aMax = Math.max(
            ...folders.get(a)!.map((entry) => entry.mentions.length),
          );
          const bMax = Math.max(
            ...folders.get(b)!.map((entry) => entry.mentions.length),
          );
          if (bMax !== aMax) return bMax - aMax;
        }
        return a.localeCompare(b);
      });
      for (const folder of folderNames) {
        const group = folders.get(folder)!;
        const folderCollapsed = collapsedFolders?.has(folder) ?? false;
        rows.push({
          kind: "folder",
          folder,
          label: folder === "" ? "Vault root" : folder,
          count: group.length,
          collapsed: folderCollapsed,
        });
        if (folderCollapsed) continue;
        for (const entry of group) {
          const expanded =
            filtering || (expandedNotes?.has(entry.path) ?? false);
          rows.push({ kind: "note", entry, expanded });
          if (!expanded) continue;
          const mentions = entryMentions(entry, query);
          if (mentions.length === 0) {
            rows.push({ kind: "hint", entry });
          } else {
            const showAll = showAllMentions?.has(entry.path) ?? false;
            const visible = showAll
              ? mentions
              : mentions.slice(0, MENTION_VISIBLE_CAP);
            for (const mention of visible) {
              rows.push({ kind: "mention", entry, mention });
            }
            if (!showAll && mentions.length > MENTION_VISIBLE_CAP) {
              rows.push({
                kind: "more-mentions",
                entry,
                hiddenCount: mentions.length - MENTION_VISIBLE_CAP,
              });
            }
          }
        }
      }
    }
  }

  const unlinked: Array<{ entry: BacklinkEntry; mention: BacklinkMention }> = [];
  for (const entry of unlinkedMentions) {
    const nameHit = !query || entryNameOrPathMatches(entry, query);
    for (const mention of entry.mentions) {
      if (nameHit || mentionMatches(mention, query)) {
        unlinked.push({ entry, mention });
      }
    }
  }
  const hasContent =
    rows.some((row) => row.kind !== "section") || unlinked.length > 0;
  if (filtering && !hasContent) return [];
  if (unlinked.length > 0 || !filtering) {
    rows.push({
      kind: "section",
      id: "unlinked",
      label: "Unlinked mentions",
      count:
        unlinkedCollapsed && unlinked.length === 0 ? null : unlinked.length,
      collapsed: unlinkedCollapsed,
    });
    if (!unlinkedCollapsed) {
      for (const { entry, mention } of unlinked) {
        rows.push({ kind: "unlinked", entry, mention });
      }
    }
  }

  return rows;
}
