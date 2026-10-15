import { describe, expect, it } from "vitest";
import { buildVisible, parseQuery } from "./filters";

describe("parseQuery", () => {
  it("extracts tag tokens with or without leading hash", () => {
    expect(parseQuery("tag:tag14").tagToks).toEqual(["tag14"]);
    expect(parseQuery("tag:#tag14").tagToks).toEqual(["tag14"]);
    expect(parseQuery("#tag14").tagToks).toEqual(["tag14"]);
  });

  it("extracts negated tags and paths", () => {
    const q = parseQuery("-tag:archive path:notes -path:temp");
    expect(q.negTagToks).toEqual(["archive"]);
    expect(q.pathToks).toEqual(["notes"]);
    expect(q.negPathToks).toEqual(["temp"]);
  });
});

describe("nodeMatchesQuery and buildVisible", () => {
  const ctx = {
    paths: ["tag14", "notes/note1.md", "notes/note2.md", "other/note3.md"],
    tags: [[], ["tag14"], ["other"], ["tag14", "special"]],
    isTag: [true, false, false, false],
    isFolder: [false, false, false, false],
    adj: [[1, 3], [0], [], [0]],
    attach: [false, false, false, false],
    showOrphans: true,
    showTags: false, // global toggle off
    showFolders: true,
    showAttach: true,
  };

  it("matches tag node when tag query is given even if showTags is false", () => {
    const visible = buildVisible("tag:tag14", ctx);
    // Index 0 is the tag node 'tag14'
    // Index 1 is note1 with tag14
    // Index 3 is note3 with tag14
    expect(visible).toEqual([0, 1, 3]);
  });

  it("matches notes and tag node with hashtag syntax", () => {
    const visible = buildVisible("#tag14", ctx);
    expect(visible).toEqual([0, 1, 3]);
  });

  it("omits tag nodes when no query and showTags is false", () => {
    const visible = buildVisible("", ctx);
    // Index 0 (tag node) is omitted because showTags is false and no tag query
    expect(visible).toEqual([1, 2, 3]);
  });

  it("includes tag nodes when showTags is true", () => {
    const visible = buildVisible("", { ...ctx, showTags: true });
    expect(visible).toEqual([0, 1, 2, 3]);
  });

  it("omits unresolved nodes when hideUnresolved is true", () => {
    const unresolvedCtx = {
      ...ctx,
      isUnresolved: [false, false, true, false],
      hideUnresolved: true,
    };
    const visible = buildVisible("", unresolvedCtx);
    // Index 2 is marked unresolved and hideUnresolved is true
    expect(visible).toEqual([1, 3]);
  });
});
