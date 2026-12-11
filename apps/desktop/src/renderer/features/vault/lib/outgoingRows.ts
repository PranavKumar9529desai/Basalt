import { dirname } from "@workspace/utils";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";

/** Link ordering inside the Links section. */
export type OutgoingSort = "first" | "name";

export interface OutgoingSectionRow {
  kind: "section";
  id: "links" | "unlinked";
  label: string;
  count: number | null;
  collapsed: boolean;
}

export interface OutgoingLinkRow {
  kind: "link";
  entry: OutgoingLinkEntry;
  /** Quiet type label for anchored links; plain links carry none. */
  kindLabel: "heading" | "block" | null;
  /** Folder context, present only when another row shares this display text. */
  folderSubtext: string | null;
  /** The target exists but the anchor does not. */
  missingAnchor: boolean;
  /** The target note does not exist yet. */
  unresolved: boolean;
}

export interface OutgoingMatchRow {
  kind: "match";
  match: OutgoingUnlinkedMatch;
}

export interface OutgoingEmptyRow {
  kind: "empty";
  id: "links" | "unlinked";
  message: string;
}

export type OutgoingRow =
  | OutgoingSectionRow
  | OutgoingLinkRow
  | OutgoingMatchRow
  | OutgoingEmptyRow;

interface BuildOutgoingRowsArgs {
  links: OutgoingLinkEntry[];
  unlinked: OutgoingUnlinkedMatch[];
  filter?: string;
  sort?: OutgoingSort;
  linksCollapsed: boolean;
  unlinkedCollapsed: boolean;
}

function linkMatches(entry: OutgoingLinkEntry, query: string): boolean {
  return (
    entry.display.toLowerCase().includes(query) ||
    entry.rawTarget.toLowerCase().includes(query) ||
    entry.subpath.toLowerCase().includes(query) ||
    (entry.subtext?.toLowerCase().includes(query) ?? false) ||
    (entry.resolvedPath?.toLowerCase().includes(query) ?? false)
  );
}

function unlinkedMatches(match: OutgoingUnlinkedMatch, query: string): boolean {
  return (
    match.excerpt.toLowerCase().includes(query) ||
    match.matchText.toLowerCase().includes(query) ||
    match.files.some((file) => file.toLowerCase().includes(query))
  );
}

/** Folder context for a row: the resolved target's folder, else the raw
 *  spelling the backend recorded for anchored rows. */
function folderContext(entry: OutgoingLinkEntry): string | null {
  if (entry.resolvedPath) {
    const folder = dirname(entry.resolvedPath);
    if (folder && folder !== ".") return folder;
  }
  return entry.subtext ?? null;
}

function kindLabelOf(
  entry: OutgoingLinkEntry,
): OutgoingLinkRow["kindLabel"] {
  if (entry.subpathKind === "heading") return "heading";
  if (entry.subpathKind === "block") return "block";
  return null;
}

/** Split an excerpt around its matched text so the row can accent it. */
export function highlightSegments(
  text: string,
  matchText: string,
): Array<{ text: string; match: boolean }> {
  if (!matchText) return [{ text, match: false }];
  const at = text.toLowerCase().indexOf(matchText.toLowerCase());
  if (at < 0) return [{ text, match: false }];
  const segments: Array<{ text: string; match: boolean }> = [];
  if (at > 0) segments.push({ text: text.slice(0, at), match: false });
  segments.push({ text: text.slice(at, at + matchText.length), match: true });
  const rest = text.slice(at + matchText.length);
  if (rest) segments.push({ text: rest, match: false });
  return segments;
}

/**
 * Row model for the outgoing panel: both section headers stay visible
 * (Obsidian keeps them even when empty), counts hide while a section is
 * collapsed, and expanded sections carry one row per link or mention.
 */
export function buildOutgoingRows({
  links,
  unlinked,
  filter = "",
  sort = "first",
  linksCollapsed,
  unlinkedCollapsed,
}: BuildOutgoingRowsArgs): OutgoingRow[] {
  const query = filter.trim().toLowerCase();
  const visibleLinks = query
    ? links.filter((entry) => linkMatches(entry, query))
    : links;
  const visibleUnlinked = query
    ? unlinked.filter((match) => unlinkedMatches(match, query))
    : unlinked;

  // Disambiguation uses every link, not the filtered subset, so a folder
  // subtext stays put while the filter changes.
  const displayCounts = new Map<string, number>();
  for (const entry of links) {
    displayCounts.set(entry.display, (displayCounts.get(entry.display) ?? 0) + 1);
  }

  const orderedLinks =
    sort === "name"
      ? [...visibleLinks].sort(
          (a, b) =>
            a.display.localeCompare(b.display) ||
            a.rawTarget.localeCompare(b.rawTarget),
        )
      : visibleLinks;

  const rows: OutgoingRow[] = [];

  rows.push({
    kind: "section",
    id: "links",
    label: "Links",
    count: linksCollapsed ? null : orderedLinks.length,
    collapsed: linksCollapsed,
  });
  if (!linksCollapsed) {
    if (orderedLinks.length === 0) {
      rows.push({
        kind: "empty",
        id: "links",
        message: query ? "No matching links." : "No outgoing links.",
      });
    } else {
      for (const entry of orderedLinks) {
        rows.push({
          kind: "link",
          entry,
          kindLabel: kindLabelOf(entry),
          folderSubtext:
            (displayCounts.get(entry.display) ?? 0) > 1
              ? folderContext(entry)
              : null,
          missingAnchor: entry.subpathKind === "missing",
          unresolved: entry.resolvedPath === null,
        });
      }
    }
  }

  rows.push({
    kind: "section",
    id: "unlinked",
    label: "Unlinked mentions",
    count: unlinkedCollapsed ? null : visibleUnlinked.length,
    collapsed: unlinkedCollapsed,
  });
  if (!unlinkedCollapsed) {
    if (visibleUnlinked.length === 0) {
      rows.push({
        kind: "empty",
        id: "unlinked",
        message: query
          ? "No matching unlinked mentions."
          : "No unlinked mentions.",
      });
    } else {
      for (const match of visibleUnlinked) rows.push({ kind: "match", match });
    }
  }

  return rows;
}
