import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SubpathWasmExports } from "@workspace/editor/types";
import {
  createLinkKeyRules,
  VaultTreeIndex,
  type LinkKeyRules,
} from "./treeIndex";
import { installRealLinkKeyRules } from "./linkRulesTestUtils";
import type { FlatTreeNode, LinkKeyEntry } from "../types";

const textEncoder = new TextEncoder();
function encodeTree(
  nodes: {
    path: string;
    isFolder?: boolean;
    leafTag?: number;
    depth?: number;
    mtime?: number;
    keys?: LinkKeyEntry[];
  }[],
): Uint8Array {
  const parts: number[] = [
    0x42, 0x54, 0x52, 0x45, 4, 0, 0, 0,
    nodes.length & 0xff,
    (nodes.length >> 8) & 0xff,
    (nodes.length >> 16) & 0xff,
    (nodes.length >> 24) & 0xff,
  ];
  for (const node of nodes) {
    const pathBytes = textEncoder.encode(node.path);
    parts.push((node.isFolder ? 1 : 0) | ((node.leafTag ?? 0) << 1));
    const depth = node.depth ?? 0;
    parts.push(depth & 0xff, (depth >> 8) & 0xff);
    parts.push(0, 0, 0, 0);
    const mtime = node.mtime ?? 0;
    parts.push(mtime & 0xff, (mtime >> 8) & 0xff, (mtime >> 16) & 0xff, (mtime >> 24) & 0xff);
    parts.push(0, 0, 0, 0);
    parts.push(pathBytes.length & 0xff, (pathBytes.length >> 8) & 0xff);
    parts.push(...pathBytes);
    const keys = node.keys ?? [];
    parts.push(keys.length);
    for (const entry of keys) {
      const keyBytes = textEncoder.encode(entry.key);
      parts.push(entry.rank & 0xff);
      parts.push(keyBytes.length & 0xff, (keyBytes.length >> 8) & 0xff);
      parts.push(...keyBytes);
    }
  }
  return Uint8Array.from(parts);
}

let rules: LinkKeyRules;
beforeAll(() => {
  rules = installRealLinkKeyRules();
});

function makeIndex(
  nodes: FlatTreeNode[],
  version = 0,
  sourceRules: LinkKeyRules = rules,
) {
  return VaultTreeIndex.from(nodes, version, sourceRules);
}

function decodeIndex(
  bytes: unknown,
  version = 0,
  sourceRules: LinkKeyRules = rules,
) {
  return VaultTreeIndex.decode(bytes, version, sourceRules);
}

/**
 * Test fixtures carry `linkKeys` exactly as Rust ships them (BTRE v4): the
 * renderer derives nothing, so the fixtures must not either — a missing key is
 * an unresolved link, not a bug in the index.
 */
const key = (entry: string, rank: number): LinkKeyEntry => ({
  key: entry,
  rank,
});

function createSampleNodes(): FlatTreeNode[] {
  return [
    {
      name: "Projects",
      path: "Projects",
      kind: "folder",
      depth: 0,
      childCount: 2,
      linkKeys: [key("projects", 0), key("projects/", 0)],
    },
    {
      name: "Active.md",
      path: "Projects/Active.md",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [
        key("projects/active.md", 0),
        key("projects/active", 1),
        key("active.md", 2),
        key("active", 3),
      ],
    },
    {
      name: "Archive",
      path: "Projects/Archive",
      kind: "folder",
      depth: 1,
      childCount: 1,
      linkKeys: [key("projects/archive", 0), key("projects/archive/", 0)],
    },
    {
      name: "Active.md",
      path: "Projects/Archive/Active.md",
      kind: "file",
      depth: 2,
      childCount: 0,
      linkKeys: [
        key("projects/archive/active.md", 0),
        key("projects/archive/active", 1),
        key("active.md", 2),
        key("active", 3),
        key("archive/active.md", 6),
        key("archive/active", 6),
      ],
    },
    {
      name: "README.md",
      path: "README.md",
      kind: "file",
      depth: 0,
      childCount: 0,
      linkKeys: [key("readme.md", 0), key("readme", 1)],
    },
  ];
}

describe("VaultTreeIndex", () => {
  it("indexes nodes by path and provides O(1) lookup", () => {
    const nodes = createSampleNodes();
    const index = makeIndex(nodes);

    expect(index.getByPath("README.md")?.name).toBe("README.md");
    expect(index.getByPath("Projects/Active.md")?.path).toBe("Projects/Active.md");
    expect(index.getByPath("NonExistent.md")).toBeUndefined();
    expect(index.isKnownPath("Projects")).toBe(true);
    expect(index.isKnownPath("Unknown")).toBe(false);
  });

  it("resolves bare wikilinks without extension", () => {
    const nodes = createSampleNodes();
    const index = makeIndex(nodes);

    const target = index.findLinkTarget("README");
    expect(target).toEqual({
      type: "note",
      path: "README.md",
      name: "README.md",
    });
  });

  it("resolves path wikilinks", () => {
    const nodes = createSampleNodes();
    const index = makeIndex(nodes);

    const target = index.findLinkTarget("Projects/Archive/Active");
    expect(target).toEqual({
      type: "note",
      path: "Projects/Archive/Active.md",
      name: "Active.md",
    });
  });

  it("disambiguates duplicate note names by proximity to sourcePath", () => {
    const nodes = createSampleNodes();
    const index = makeIndex(nodes);

    // When linking from "Projects/Overview.md", it should prefer "Projects/Active.md" over Archive
    const near = index.findLinkTarget("Active", "Projects/Overview.md");
    expect(near?.path).toBe("Projects/Active.md");

    // When linking from "Projects/Archive/Old.md", it should prefer Archive
    const archived = index.findLinkTarget("Active", "Projects/Archive/Old.md");
    expect(archived?.path).toBe("Projects/Archive/Active.md");
  });

  it("resolves folder targets", () => {
    const nodes = createSampleNodes();
    const index = makeIndex(nodes);

    const folder = index.findLinkTarget("Projects/");
    expect(folder).toEqual({
      type: "folder",
      path: "Projects",
      name: "Projects",
    });
  });

  it("resolves the Excalidraw shorthand to the .md file", () => {
    // The bug this guards: the file is `ASGI Server.excalidraw.md`, notes link
    // it as `[[ASGI Server.excalidraw]]`, and only Rust knows that mapping.
    const nodes: FlatTreeNode[] = [
      {
        name: "ASGI Server.excalidraw.md",
        path: "Excalidraw/ASGI Server.excalidraw.md",
        kind: "file",
        depth: 1,
        childCount: 0,
        leafKind: "drawing",
        linkKeys: [
          key("excalidraw/asgi server.excalidraw.md", 0),
          key("excalidraw/asgi server.excalidraw", 1),
          key("asgi server.excalidraw.md", 2),
          key("asgi server.excalidraw", 3),
          key("excalidraw/asgi server", 4),
          key("asgi server", 5),
          key("asgi server.excalidraw", 6),
        ],
      },
    ];
    const index = makeIndex(nodes);

    expect(index.findLinkTarget("Excalidraw/ASGI Server.excalidraw")?.path).toBe(
      "Excalidraw/ASGI Server.excalidraw.md",
    );
    expect(
      index.findLinkTarget("Excalidraw/ASGI Server.excalidraw")?.leafKind,
    ).toBe("drawing");
    expect(index.findLinkTarget("![[ASGI Server.excalidraw]]")?.path).toBeUndefined();
    expect(index.findLinkTarget("ASGI Server.excalidraw|x")?.path).toBe(
      "Excalidraw/ASGI Server.excalidraw.md",
    );
  });

  it("carries the indexed leaf kind on resolved targets", () => {
    const nodes: FlatTreeNode[] = [
      {
        name: "carfleet.md",
        path: "Excalidraw/carfleet.md",
        kind: "file",
        depth: 1,
        childCount: 0,
        leafKind: "drawing",
        linkKeys: [
          key("excalidraw/carfleet.md", 0),
          key("excalidraw/carfleet", 1),
          key("carfleet.md", 2),
          key("carfleet", 3),
        ],
      },
      {
        name: "Note.md",
        path: "Note.md",
        kind: "file",
        depth: 0,
        childCount: 0,
        leafKind: "markdown",
        linkKeys: [key("note.md", 0), key("note", 1)],
      },
    ];
    const index = makeIndex(nodes);

    expect(index.findLinkTarget("carfleet")).toEqual({
      type: "note",
      path: "Excalidraw/carfleet.md",
      name: "carfleet.md",
      leafKind: "drawing",
    });
    expect(index.findLinkTarget("Note")?.leafKind).toBe("markdown");
  });

  it("leaves unknown spellings unresolved instead of guessing", () => {
    const index = makeIndex(createSampleNodes());
    expect(index.findLinkTarget("Projects/Missing")).toBeUndefined();
    expect(index.findLinkTarget("")).toBeUndefined();
  });

  it("handles case-insensitivity in link queries", () => {
    const nodes = createSampleNodes();
    const index = makeIndex(nodes);

    const target = index.findLinkTarget("readme");
    expect(target?.path).toBe("README.md");
  });

  it("resolves an empty target to the source note", () => {
    const index = makeIndex(createSampleNodes());
    expect(index.findLinkTarget("#Heading", "Projects/Active.md")?.path).toBe(
      "Projects/Active.md",
    );
    expect(index.findLinkTarget("|alias", "Projects/Active.md")?.path).toBe(
      "Projects/Active.md",
    );
    expect(index.findLinkTarget("#Heading")).toBeUndefined();
  });

  it("resolves relative targets against the source folder", () => {
    const index = makeIndex(createSampleNodes());
    expect(index.findLinkTarget("./Active", "Projects/Overview.md")?.path).toBe(
      "Projects/Active.md",
    );
    expect(
      index.findLinkTarget("../Active", "Projects/Archive/Old.md")?.path,
    ).toBe("Projects/Active.md");
    expect(index.findLinkTarget("./Missing", "Projects/Overview.md")).toBeUndefined();
  });

  it("resolves leading-root targets exactly without suffix fallback", () => {
    const index = makeIndex(createSampleNodes());
    expect(index.findLinkTarget("/Projects/Archive/Active")?.path).toBe(
      "Projects/Archive/Active.md",
    );
    expect(index.findLinkTarget("/Active")).toBeUndefined();
    expect(index.findLinkTarget("/Projects/Active.md")?.path).toBe(
      "Projects/Active.md",
    );
  });

  it("repairs escaped pipes, NBSP and decomposed accents before lookup", () => {
    const nodes: FlatTreeNode[] = [
      {
        name: "My Note.md",
        path: "My Note.md",
        kind: "file",
        depth: 0,
        childCount: 0,
        linkKeys: [key("my note.md", 0), key("my note", 1)],
      },
      {
        name: "Café.md",
        path: "Café.md",
        kind: "file",
        depth: 0,
        childCount: 0,
        linkKeys: [key("café.md", 0), key("café", 1)],
      },
      {
        name: "Active.md",
        path: "Active.md",
        kind: "file",
        depth: 0,
        childCount: 0,
        linkKeys: [key("active.md", 0), key("active", 1)],
      },
    ];
    const index = makeIndex(nodes);
    expect(index.findLinkTarget("My\u00a0Note")?.path).toBe("My Note.md");
    expect(index.findLinkTarget("Cafe\u0301")?.path).toBe("Café.md");
    expect(index.findLinkTarget("Active\\|alias")?.path).toBe("Active.md");
    // Internal backslashes are path separators, exactly as in Rust.
    expect(index.findLinkTarget("Active\\")?.path).toBe("Active.md");
  });

  it("resolves targets under a source note from Rust-scoped paths", () => {
    const index = makeIndex(createSampleNodes());
    expect(
      index.findLinkTarget("Active\\", "Projects/Archive/Old.md")?.path,
    ).toBe("Projects/Archive/Active.md");
    expect(
      index.findLinkTarget("Projects\\Archive\\Active", "README.md")?.path,
    ).toBe("Projects/Archive/Active.md");
    // Empty target names the note it was written in; without a source it is
    // just an empty key.
    expect(index.findLinkTarget("#Any heading", "README.md")?.path).toBe(
      "README.md",
    );
    expect(index.findLinkTarget("#Any heading")).toBeUndefined();
  });

  it("prefers unrelated notes by shortest path after proximity", () => {
    const node = (path: string, depth: number): FlatTreeNode => ({
      name: path.split("/").at(-1)!,
      path,
      kind: "file",
      depth,
      childCount: 0,
      linkKeys: [key("plan", 3)],
    });
    const index = makeIndex([
      node("other/plan.md", 1),
      node("other/deep/plan.md", 2),
    ]);
    expect(index.findLinkTarget("plan", "team/source.md")?.path).toBe(
      "other/plan.md",
    );
  });

  it("degrades to unresolved when a stale WASM instance traps", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const memory = new WebAssembly.Memory({ initial: 1 });
      const trapRules = createLinkKeyRules({
        fm_alloc: () => 8,
        fm_ptr: () => 0,
        fm_len: () => 0,
        wl_alloc_selector: () => 512,
        wl_link_lookup: () => {
          throw new Error("RuntimeError: unreachable");
        },
        wl_compare_candidates: () => {
          throw new Error("RuntimeError: unreachable");
        },
        memory,
      } as unknown as SubpathWasmExports);
      const index = makeIndex(createSampleNodes(), 0, trapRules);
      // A trap does not escape findLinkTarget: the link is unresolved until
      // a successful WASM reinit installs fresh rules.
      expect(index.findLinkTarget("README")).toBeUndefined();
      expect(index.findLinkTarget("Active", "Projects/Overview.md")).toBeUndefined();
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });
});


describe("VaultTreeIndex columnar read model", () => {
  it("decodes BTRE v4 directly and returns coded errors without an index", () => {
    const bytes = encodeTree([
      { path: "Projects", isFolder: true, depth: 0 },
      {
        path: "Projects/Active.md",
        leafTag: 1,
        depth: 1,
        mtime: 50,
        keys: [key("projects/active", 1), key("active", 3)],
      },
    ]);
    const decoded = decodeIndex(bytes, 7);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.index.version).toBe(7);
    expect(decoded.index.treeVersion).toBe(7);
    expect(decoded.index.count).toBe(2);
    expect(decoded.index.columns.paths).toEqual([
      "Projects",
      "Projects/Active.md",
    ]);
    expect(decoded.index.getByPath("Projects/Active.md")?.path).toBe(
      "Projects/Active.md",
    );
    expect(decoded.index.byPath.get("Projects/Active.md")?.mtime).toBe(50);
    expect(decoded.index.findLinkTarget("Projects/Active")?.path).toBe(
      "Projects/Active.md",
    );
    expect(decoded.index.toFlatNodes().map((node) => node.path)).toEqual([
      "Projects",
      "Projects/Active.md",
    ]);

    const malformed = decodeIndex(new Uint8Array([0, 1, 2]));
    expect(malformed).toMatchObject({
      ok: false,
      error: { code: "tree_truncated" },
    });
  });

  it("publishes metadata patches copy-on-write with a bumped version", () => {
    const bytes = encodeTree([
      { path: "a.md", leafTag: 1, mtime: 10, keys: [key("a", 1)] },
      { path: "b.md", leafTag: 1, mtime: 20, keys: [key("b", 1)] },
      { path: "a.md", leafTag: 1, mtime: 30, keys: [key("a", 2)] },
    ]);
    const decoded = decodeIndex(bytes, 1);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const before = decoded.index;
    const oldNode = before.getByPath("b.md");
    expect(oldNode?.mtime).toBe(20);

    const after = before.patchMetadata(new Map([["a.md", 99]]));
    expect(after).not.toBe(before);
    expect(after.version).toBe(2);
    expect(after.treeVersion).toBe(2);
    expect(after.columns.mtime).not.toBe(before.columns.mtime);
    expect(after.columns.flags).toBe(before.columns.flags);
    expect(after.columns.depth).toBe(before.columns.depth);
    expect(after.columns.childCount).toBe(before.columns.childCount);
    expect(after.columns.ctime).toBe(before.columns.ctime);
    expect(after.columns.paths).toBe(before.columns.paths);
    expect(after.columns.names).toBe(before.columns.names);
    expect(after.columns.linkOffsets).toHaveLength(0);
    expect(after.columns.linkKeyStrings).toHaveLength(0);
    expect(after.columns.linkRanks).toHaveLength(0);
    expect(after.columns.byPath).toBe(before.columns.byPath);
    expect(after.columns.linkLookups).toBe(before.columns.linkLookups);
    expect(after.columns.linkLookupIndex).toBe(before.columns.linkLookupIndex);
    expect(after.columns.linkLookupRows).toBe(before.columns.linkLookupRows);
    // Both rows claiming the duplicate path are patched; old snapshot stays old.
    expect(Array.from(after.columns.mtime)).toEqual([99, 20, 99]);
    expect(Array.from(before.columns.mtime)).toEqual([10, 20, 30]);
    expect(before.getByPath("a.md")?.mtime).toBe(30);
    expect(after.getByPath("a.md")?.mtime).toBe(99);
    expect(after.getByPath("b.md")).toBe(oldNode);
    expect(before.patchMetadata(new Map([["b.md", 20]]))).toBe(before);
    expect(before.patchMetadata(new Map([["missing.md", 5]]))).toBe(before);
  });

  it("preserves duplicate paths and exact-scope rank filtering", () => {
    const index = makeIndex([
      {
        name: "dup.md",
        path: "dup.md",
        kind: "file",
        depth: 0,
        childCount: 0,
        mtime: 1,
        linkKeys: [key("dup", 1)],
      },
      {
        name: "dup.md",
        path: "dup.md",
        kind: "file",
        depth: 0,
        childCount: 0,
        mtime: 2,
        linkKeys: [key("dup", 0), key("dup", 5)],
      },
      {
        name: "other.md",
        path: "folder/other.md",
        kind: "file",
        depth: 1,
        childCount: 0,
        linkKeys: [key("folder/other.md", 0), key("folder/other", 1), key("other", 2)],
      },
    ]);
    expect(index.toFlatNodes()).toHaveLength(3);
    expect(index.getByPath("dup.md")?.mtime).toBe(2);
    expect(index.findLinkTarget("dup")?.path).toBe("dup.md");
    expect(index.findLinkTarget("dup", "folder/other.md")?.path).toBe("dup.md");
    // Leading-root lookup only accepts exact-path ranks (0/1), not tail ranks.
    expect(index.findLinkTarget("/other")?.path).toBeUndefined();
    expect(index.findLinkTarget("/folder/other")?.path).toBe("folder/other.md");
  });

  it("keeps Rust-provided row order authoritative without client sorting", () => {
    const index = makeIndex([
      { name: "z.md", path: "z.md", kind: "file", depth: 0, childCount: 0 },
      { name: "a.md", path: "a.md", kind: "file", depth: 0, childCount: 0 },
      { name: "m.md", path: "m.md", kind: "file", depth: 0, childCount: 0 },
    ]);
    expect(index.toFlatNodes().map((node) => node.path)).toEqual([
      "z.md",
      "a.md",
      "m.md",
    ]);
    expect("openFolders" in index).toBe(false);
    expect("sortOrder" in index).toBe(false);
  });
});
