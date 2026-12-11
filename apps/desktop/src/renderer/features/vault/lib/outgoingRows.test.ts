import { describe, expect, it } from "vitest";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";
import { buildOutgoingRows, highlightSegments } from "./outgoingRows";

function link(
  rawTarget: string,
  overrides: Partial<OutgoingLinkEntry> = {},
): OutgoingLinkEntry {
  return {
    rawTarget,
    subpath: "",
    resolvedPath: rawTarget,
    subpathKind: "none",
    display: rawTarget,
    subtext: null,
    targetLine: null,
    ...overrides,
  };
}

const match: OutgoingUnlinkedMatch = {
  line: 1,
  startColumn: 0,
  endColumn: 5,
  excerpt: "alpha",
  matchText: "alpha",
  files: ["alpha.md"],
};

describe("buildOutgoingRows", () => {
  it("keeps both headers visible and lists rows under them", () => {
    const rows = buildOutgoingRows({
      links: [link("a"), link("b")],
      unlinked: [match],
      linksCollapsed: false,
      unlinkedCollapsed: false,
    });
    expect(rows.map((row) => row.kind)).toEqual([
      "section",
      "link",
      "link",
      "section",
      "match",
    ]);
    expect(rows[0]).toMatchObject({ id: "links", count: 2 });
    expect(rows[3]).toMatchObject({ id: "unlinked", count: 1 });
  });

  it("hides a collapsed section's rows and count", () => {
    const rows = buildOutgoingRows({
      links: [link("a")],
      unlinked: [],
      linksCollapsed: true,
      unlinkedCollapsed: true,
    });
    expect(rows.map((row) => row.kind)).toEqual(["section", "section"]);
    expect(rows[0]).toMatchObject({ count: null, collapsed: true });
    expect(rows[1]).toMatchObject({ count: null, collapsed: true });
  });

  it("renders an empty row for an expanded section with no data", () => {
    const rows = buildOutgoingRows({
      links: [],
      unlinked: [],
      linksCollapsed: false,
      unlinkedCollapsed: false,
    });
    expect(rows.map((row) => row.kind)).toEqual([
      "section",
      "empty",
      "section",
      "empty",
    ]);
  });

  it("filters links and unlinked mentions case-insensitively", () => {
    const rows = buildOutgoingRows({
      links: [link("alpha"), link("beta")],
      unlinked: [match],
      filter: "ALP",
      linksCollapsed: false,
      unlinkedCollapsed: false,
    });
    expect(rows.map((row) => row.kind)).toEqual([
      "section",
      "link",
      "section",
      "match",
    ]);
    expect(rows[0]).toMatchObject({ id: "links", count: 1 });
    expect(rows[2]).toMatchObject({ id: "unlinked", count: 1 });
  });

  it("adds folder subtext only to colliding display names", () => {
    const rows = buildOutgoingRows({
      links: [
        link("Meeting", { resolvedPath: "work/Meeting.md" }),
        link("Meeting", { resolvedPath: "home/Meeting.md" }),
        link("Solo", { resolvedPath: "work/Solo.md" }),
      ],
      unlinked: [],
      linksCollapsed: false,
      unlinkedCollapsed: true,
    });
    const links = rows.filter((row) => row.kind === "link");
    expect(links[0]).toMatchObject({ folderSubtext: "work" });
    expect(links[1]).toMatchObject({ folderSubtext: "home" });
    expect(links[2]).toMatchObject({ folderSubtext: null });
  });

  it("sorts links by name when asked, keeping first-in-note by default", () => {
    const links = [link("Zeta"), link("alpha"), link("Beta")];
    const first = buildOutgoingRows({
      links,
      unlinked: [],
      linksCollapsed: false,
      unlinkedCollapsed: true,
    }).filter((row) => row.kind === "link");
    expect(first.map((row) => row.kind === "link" && row.entry.display)).toEqual([
      "Zeta",
      "alpha",
      "Beta",
    ]);

    const byName = buildOutgoingRows({
      links,
      unlinked: [],
      sort: "name",
      linksCollapsed: false,
      unlinkedCollapsed: true,
    }).filter((row) => row.kind === "link");
    expect(byName.map((row) => row.kind === "link" && row.entry.display)).toEqual([
      "alpha",
      "Beta",
      "Zeta",
    ]);
  });

  it("labels heading and block links and flags missing anchors", () => {
    const rows = buildOutgoingRows({
      links: [
        link("note#Intro", { subpath: "Intro", subpathKind: "heading" }),
        link("note#^abc", { subpath: "^abc", subpathKind: "block" }),
        link("note#Gone", { subpath: "Gone", subpathKind: "missing" }),
        link("note", {}),
      ],
      unlinked: [],
      linksCollapsed: false,
      unlinkedCollapsed: true,
    });
    const links = rows.filter((row) => row.kind === "link");
    expect(links[0]).toMatchObject({ kindLabel: "heading", missingAnchor: false });
    expect(links[1]).toMatchObject({ kindLabel: "block", missingAnchor: false });
    expect(links[2]).toMatchObject({ kindLabel: null, missingAnchor: true });
    expect(links[3]).toMatchObject({ kindLabel: null, missingAnchor: false });
  });

  it("marks links whose target does not exist as unresolved", () => {
    const rows = buildOutgoingRows({
      links: [link("Ghost", { resolvedPath: null })],
      unlinked: [],
      linksCollapsed: false,
      unlinkedCollapsed: true,
    });
    expect(rows.find((row) => row.kind === "link")).toMatchObject({
      unresolved: true,
    });
  });
});

describe("highlightSegments", () => {
  it("splits the excerpt around the matched text", () => {
    expect(highlightSegments("The alpha note", "alpha")).toEqual([
      { text: "The ", match: false },
      { text: "alpha", match: true },
      { text: " note", match: false },
    ]);
  });

  it("matches case-insensitively and keeps the source casing", () => {
    expect(highlightSegments("Alpha one", "alpha")).toEqual([
      { text: "Alpha", match: true },
      { text: " one", match: false },
    ]);
  });

  it("returns the whole text when the match is absent", () => {
    expect(highlightSegments("nothing here", "alpha")).toEqual([
      { text: "nothing here", match: false },
    ]);
  });
});
