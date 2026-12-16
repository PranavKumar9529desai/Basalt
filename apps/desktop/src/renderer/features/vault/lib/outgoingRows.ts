import { dirname } from "@workspace/utils";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";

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
  /** Parent folder of the resolved target, shown inline when non-empty. */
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
  return entry.subtext && entry.subtext !== entry.display
    ? entry.subtext
    : null;
}

function kindLabelOf(entry: OutgoingLinkEntry): OutgoingLinkRow["kindLabel"] {
  if (entry.subpathKind === "heading") return "heading";
  if (entry.subpathKind === "block") return "block";
  return null;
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

  // A filter matching nothing collapses to the view's single
  // no-matches state (mirroring buildBacklinksRows' []) instead of
  // per-section empty rows.
  if (query && visibleLinks.length === 0 && visibleUnlinked.length === 0) {
    return [];
  }

  const orderedLinks = visibleLinks;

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
          folderSubtext: folderContext(entry),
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
