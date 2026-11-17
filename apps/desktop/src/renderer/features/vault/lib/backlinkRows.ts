import type { BacklinkEntry, BacklinkMention } from "../types";

export interface BacklinksSectionRow {
  kind: "section";
  id: "linked" | "unlinked";
  label: string;
  count: number | null;
  collapsed: boolean;
}

export interface BacklinksNoteRow {
  kind: "note";
  entry: BacklinkEntry;
}

export interface BacklinksMentionRow {
  kind: "mention";
  entry: BacklinkEntry;
  mention: BacklinkMention;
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
  | BacklinksNoteRow
  | BacklinksMentionRow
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

function entryMentions(entry: BacklinkEntry, query: string): BacklinkMention[] {
  if (!query || entry.name.toLowerCase().includes(query)) return entry.mentions;
  return entry.mentions.filter((mention) => mentionMatches(mention, query));
}

function entryMatches(entry: BacklinkEntry, query: string): boolean {
  return (
    !query ||
    entry.name.toLowerCase().includes(query) ||
    entry.mentions.some((mention) => mentionMatches(mention, query))
  );
}

interface BuildBacklinksRowsArgs {
  backlinks: BacklinkEntry[];
  unlinkedMentions: BacklinkEntry[];
  filter: string;
  linkedCollapsed: boolean;
  unlinkedCollapsed: boolean;
}

export function buildBacklinksRows({
  backlinks,
  unlinkedMentions,
  filter,
  linkedCollapsed,
  unlinkedCollapsed,
}: BuildBacklinksRowsArgs): BacklinksRow[] {
  const query = filter.trim().toLowerCase();
  const filtering = query.length > 0;
  const rows: BacklinksRow[] = [];

  const linked = backlinks.filter((entry) => entryMatches(entry, query));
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
      for (const entry of linked) {
        rows.push({ kind: "note", entry });
        const mentions = entryMentions(entry, query);
        if (mentions.length === 0) {
          rows.push({ kind: "hint", entry });
        } else {
          for (const mention of mentions) {
            rows.push({ kind: "mention", entry, mention });
          }
        }
      }
    }
  }

  const unlinked: Array<{ entry: BacklinkEntry; mention: BacklinkMention }> = [];
  for (const entry of unlinkedMentions) {
    const nameHit = !query || entry.name.toLowerCase().includes(query);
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
