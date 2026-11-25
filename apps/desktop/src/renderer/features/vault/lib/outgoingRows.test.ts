import { describe, expect, it } from "vitest";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";
import { buildOutgoingRows } from "./outgoingRows";

function link(rawTarget: string): OutgoingLinkEntry {
  return {
    rawTarget,
    subpath: "",
    resolvedPath: rawTarget,
    subpathKind: "none",
    display: rawTarget,
    subtext: null,
    targetLine: null,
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
});
