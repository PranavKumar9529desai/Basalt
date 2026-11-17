import { describe, expect, it } from "vitest";
import type { BacklinkEntry } from "../types";
import { buildBacklinksRows, unlinkedMentionCount } from "./backlinkRows";

const entry = (
  name: string,
  mentions: BacklinkEntry["mentions"] = [],
): BacklinkEntry => ({ path: `notes/${name}.md`, name, mentions });

describe("buildBacklinksRows", () => {
  it("shelves linked and unlinked mentions with section counts", () => {
    const rows = buildBacklinksRows({
      backlinks: [entry("a", [{ line: 1, excerpt: "one" }]), entry("b")],
      unlinkedMentions: [entry("c", [{ line: 4, excerpt: "three" }])],
      filter: "",
      linkedCollapsed: false,
      unlinkedCollapsed: false,
    });
    expect(rows.map((row) => row.kind)).toEqual([
      "section",
      "note",
      "mention",
      "note",
      "hint",
      "section",
      "unlinked",
    ]);
    expect(rows[0]).toMatchObject({ id: "linked", count: 2 });
    expect(rows[5]).toMatchObject({ id: "unlinked", count: 1 });
  });

  it("keeps the collapsed section header and drops its rows", () => {
    const rows = buildBacklinksRows({
      backlinks: [entry("a", [{ line: 1, excerpt: "one" }])],
      unlinkedMentions: [entry("c", [{ line: 4, excerpt: "three" }])],
      filter: "",
      linkedCollapsed: true,
      unlinkedCollapsed: false,
    });
    expect(rows.map((row) => row.kind)).toEqual(["section", "section", "unlinked"]);
  });

  it("filters linked rows by excerpt and unlinked rows by note name", () => {
    const rows = buildBacklinksRows({
      backlinks: [
        entry("alpha", [
          { line: 1, excerpt: "keep this" },
          { line: 2, excerpt: "drop this" },
        ]),
      ],
      unlinkedMentions: [
        entry("Beta", [{ line: 3, excerpt: "read about Basalt" }]),
      ],
      filter: "keep",
      linkedCollapsed: false,
      unlinkedCollapsed: false,
    });
    const mentionRows = rows.filter((row) => row.kind === "mention");
    expect(mentionRows).toHaveLength(1);
    expect(rows.some((row) => row.kind === "unlinked")).toBe(false);

    const byName = buildBacklinksRows({
      backlinks: [],
      unlinkedMentions: [
        entry("Beta", [{ line: 3, excerpt: "read about Basalt" }]),
      ],
      filter: "beta",
      linkedCollapsed: false,
      unlinkedCollapsed: false,
    });
    expect(byName.some((row) => row.kind === "unlinked")).toBe(true);
  });

  it("keeps the unlinked header reachable before its lazy load", () => {
    const rows = buildBacklinksRows({
      backlinks: [entry("a", [{ line: 1, excerpt: "one" }])],
      unlinkedMentions: [],
      filter: "",
      linkedCollapsed: false,
      unlinkedCollapsed: true,
    });
    const section = rows.find(
      (row) => row.kind === "section" && row.id === "unlinked",
    );
    expect(section).toMatchObject({ count: null, collapsed: true });
  });

  it("counts unlinked mention lines, not notes", () => {
    expect(
      unlinkedMentionCount([
        entry("a", [
          { line: 1, excerpt: "one" },
          { line: 2, excerpt: "two" },
        ]),
        entry("b", [{ line: 3, excerpt: "three" }]),
      ]),
    ).toBe(3);
  });
});
