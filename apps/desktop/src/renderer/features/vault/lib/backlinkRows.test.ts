import { describe, expect, it } from "vitest";
import type { BacklinkEntry } from "../types";
import { buildBacklinksRows, unlinkedMentionCount } from "./backlinkRows";

const entry = (
  name: string,
  mentions: BacklinkEntry["mentions"] = [],
  path = `notes/${name}.md`,
): BacklinkEntry => ({ path, name, mentions });

const base = {
  backlinks: [] as BacklinkEntry[],
  unlinkedMentions: [] as BacklinkEntry[],
  filter: "",
  linkedCollapsed: false,
  unlinkedCollapsed: false,
};

describe("buildBacklinksRows", () => {
  it("shelves linked and unlinked mentions with section counts", () => {
    const rows = buildBacklinksRows({
      ...base,
      backlinks: [entry("a", [{ line: 1, excerpt: "one" }]), entry("b")],
      unlinkedMentions: [entry("c", [{ line: 4, excerpt: "three" }])],
    });
    expect(rows.map((row) => row.kind)).toEqual([
      "section",
      "folder",
      "note",
      "note",
      "section",
      "unlinked",
    ]);
    expect(rows[0]).toMatchObject({ id: "linked", count: 2 });
    expect(rows[1]).toMatchObject({ kind: "folder", folder: "notes", count: 2, collapsed: false });
    expect(rows[4]).toMatchObject({ id: "unlinked", count: 1 });
  });

  it("collapses mentions by default and reveals them for expanded notes", () => {
    const backlinks = [entry("a", [{ line: 1, excerpt: "one" }])];
    const collapsed = buildBacklinksRows({ ...base, backlinks });
    expect(collapsed.some((row) => row.kind === "mention")).toBe(false);
    expect(collapsed.find((row) => row.kind === "note")).toMatchObject({ expanded: false });

    const expanded = buildBacklinksRows({
      ...base,
      backlinks,
      expandedNotes: new Set(["notes/a.md"]),
    });
    expect(expanded.map((row) => row.kind)).toContain("mention");
    expect(expanded.find((row) => row.kind === "note")).toMatchObject({ expanded: true });
  });

  it("groups notes by folder and folds a folder from its header state", () => {
    const backlinks = [
      entry("root-note", [], "top.md"),
      entry("b", [{ line: 1, excerpt: "x" }], "projects/b.md"),
      entry("a", [{ line: 1, excerpt: "y" }], "projects/a.md"),
    ];
    const rows = buildBacklinksRows({ ...base, backlinks });
    const folders = rows.filter((row) => row.kind === "folder");
    expect(folders.map((row) => [row.folder, row.label, row.count])).toEqual([
      ["", "Vault root", 1],
      ["projects", "projects", 2],
    ]);

    const folded = buildBacklinksRows({
      ...base,
      backlinks,
      collapsedFolders: new Set(["projects"]),
    });
    expect(folded.find((row) => row.kind === "folder" && row.folder === "projects")).toMatchObject({ collapsed: true });
    expect(folded.some((row) => row.kind === "note" && row.entry.path === "projects/a.md")).toBe(false);
    expect(folded.some((row) => row.kind === "note" && row.entry.path === "top.md")).toBe(true);
  });

  it("sorts notes by name by default and by most mentions on request", () => {
    const backlinks = [
      entry("alpha", [{ line: 1, excerpt: "one" }], "notes/alpha.md"),
      entry("beta", [
        { line: 1, excerpt: "one" },
        { line: 2, excerpt: "two" },
        { line: 3, excerpt: "three" },
      ], "notes/beta.md"),
    ];
    const byName = buildBacklinksRows({ ...base, backlinks });
    expect(byName.filter((row) => row.kind === "note").map((row) => row.entry.name)).toEqual(["alpha", "beta"]);

    const byMentions = buildBacklinksRows({ ...base, backlinks, sort: "mentions" });
    expect(byMentions.filter((row) => row.kind === "note").map((row) => row.entry.name)).toEqual(["beta", "alpha"]);
  });

  it("caps visible mentions at three with a more-mentions row", () => {
    const mentions = [1, 2, 3, 4, 5].map((line) => ({ line, excerpt: `m${line}` }));
    const backlinks = [entry("a", mentions)];
    const rows = buildBacklinksRows({
      ...base,
      backlinks,
      expandedNotes: new Set(["notes/a.md"]),
    });
    expect(rows.filter((row) => row.kind === "mention")).toHaveLength(3);
    expect(rows.find((row) => row.kind === "more-mentions")).toMatchObject({ hiddenCount: 2 });

    const all = buildBacklinksRows({
      ...base,
      backlinks,
      expandedNotes: new Set(["notes/a.md"]),
      showAllMentions: new Set(["notes/a.md"]),
    });
    expect(all.filter((row) => row.kind === "mention")).toHaveLength(5);
    expect(all.some((row) => row.kind === "more-mentions")).toBe(false);
  });

  it("keeps the collapsed section header and drops its rows", () => {
    const rows = buildBacklinksRows({
      ...base,
      backlinks: [entry("a", [{ line: 1, excerpt: "one" }])],
      unlinkedMentions: [entry("c", [{ line: 4, excerpt: "three" }])],
      linkedCollapsed: true,
    });
    expect(rows.map((row) => row.kind)).toEqual(["section", "section", "unlinked"]);
  });

  it("filters linked rows by excerpt and unlinked rows by note name", () => {
    const rows = buildBacklinksRows({
      ...base,
      backlinks: [
        entry("alpha", [
          { line: 1, excerpt: "keep this" },
          { line: 2, excerpt: "drop this" },
        ]),
      ],
      unlinkedMentions: [entry("Beta", [{ line: 3, excerpt: "read about Basalt" }])],
      filter: "keep",
    });
    const mentionRows = rows.filter((row) => row.kind === "mention");
    expect(mentionRows).toHaveLength(1);
    expect(rows.some((row) => row.kind === "unlinked")).toBe(false);

    const byName = buildBacklinksRows({
      ...base,
      unlinkedMentions: [entry("Beta", [{ line: 3, excerpt: "read about Basalt" }])],
      filter: "beta",
    });
    expect(byName.some((row) => row.kind === "unlinked")).toBe(true);
  });

  it("filters by folder path as well as name and excerpt", () => {
    const rows = buildBacklinksRows({
      ...base,
      backlinks: [entry("a", [{ line: 1, excerpt: "one" }], "projects/a.md")],
      filter: "projects",
    });
    expect(rows.some((row) => row.kind === "note")).toBe(true);
    const miss = buildBacklinksRows({
      ...base,
      backlinks: [entry("a", [{ line: 1, excerpt: "one" }], "projects/a.md")],
      filter: "archive",
    });
    expect(miss.some((row) => row.kind === "note")).toBe(false);
  });

  it("keeps the unlinked header reachable before its lazy load", () => {
    const rows = buildBacklinksRows({
      ...base,
      backlinks: [entry("a", [{ line: 1, excerpt: "one" }])],
      unlinkedCollapsed: true,
    });
    const section = rows.find((row) => row.kind === "section" && row.id === "unlinked");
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
