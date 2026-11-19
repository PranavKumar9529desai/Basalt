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
  linksCollapsed: boolean;
  unlinkedCollapsed: boolean;
}

/**
 * Row model for the outgoing panel: both section headers stay visible
 * (Obsidian keeps them even when empty), counts hide while a section is
 * collapsed, and expanded sections carry one row per link or mention.
 */
export function buildOutgoingRows({
  links,
  unlinked,
  linksCollapsed,
  unlinkedCollapsed,
}: BuildOutgoingRowsArgs): OutgoingRow[] {
  const rows: OutgoingRow[] = [];

  rows.push({
    kind: "section",
    id: "links",
    label: "Links",
    count: linksCollapsed ? null : links.length,
    collapsed: linksCollapsed,
  });
  if (!linksCollapsed) {
    if (links.length === 0) {
      rows.push({ kind: "empty", id: "links", message: "No outgoing links." });
    } else {
      for (const entry of links) rows.push({ kind: "link", entry });
    }
  }

  rows.push({
    kind: "section",
    id: "unlinked",
    label: "Unlinked mentions",
    count: unlinkedCollapsed ? null : unlinked.length,
    collapsed: unlinkedCollapsed,
  });
  if (!unlinkedCollapsed) {
    if (unlinked.length === 0) {
      rows.push({
        kind: "empty",
        id: "unlinked",
        message: "No unlinked mentions.",
      });
    } else {
      for (const match of unlinked) rows.push({ kind: "match", match });
    }
  }

  return rows;
}
