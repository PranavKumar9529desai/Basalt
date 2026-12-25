import { describe, expect, it } from "vitest";
import {
  columnsToFlatNodes,
  decodeBinaryTree,
  decodeTreeColumns,
} from "./binaryTree";
import type { VaultTreeColumns } from "../types";
import { filterVisibleRows, filterVisibleTreeNodes } from "./visibleNodes";

interface TestNode {
  path: string;
  isFolder?: boolean;
  leafTag?: number;
  depth?: number;
  childCount?: number;
  mtime?: number;
  ctime?: number;
  keys?: { key: string; rank: number }[];
}

const textEncoder = new TextEncoder();

function encodeV4(nodes: TestNode[]): Uint8Array {
  const parts: number[] = [
    0x42, 0x54, 0x52, 0x45, 4, 0, 0, 0,
    nodes.length & 0xff,
    (nodes.length >> 8) & 0xff,
    (nodes.length >> 16) & 0xff,
    (nodes.length >> 24) & 0xff,
  ];
  for (const node of nodes) {
    const pathBytes = textEncoder.encode(node.path);
    const flags = (node.isFolder ? 1 : 0) | ((node.leafTag ?? 0) << 1);
    parts.push(flags);
    const depth = node.depth ?? 0;
    parts.push(depth & 0xff, (depth >> 8) & 0xff);
    const childCount = node.childCount ?? 0;
    parts.push(
      childCount & 0xff,
      (childCount >> 8) & 0xff,
      (childCount >> 16) & 0xff,
      (childCount >> 24) & 0xff,
    );
    for (const time of [node.mtime ?? 0, node.ctime ?? 0]) {
      parts.push(
        time & 0xff,
        (time >> 8) & 0xff,
        (time >> 16) & 0xff,
        (time >> 24) & 0xff,
      );
    }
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

describe("decodeBinaryTree", () => {
  it("returns array if input is already FlatTreeNode[]", () => {
    const raw = [
      {
        name: "test.md",
        path: "/v/test.md",
        relPath: "test.md",
        kind: "file" as const,
        depth: 0,
        childCount: 0,
      },
    ];
    expect(decodeBinaryTree(raw)).toEqual(raw);
  });

  it("decodes binary BTRE buffer correctly", () => {
    const encoder = new TextEncoder();
    const vaultPath = "/home/vault";
    const vaultBytes = encoder.encode(vaultPath);

    const relPath1 = "docs";
    const relBytes1 = encoder.encode(relPath1);

    const relPath2 = "docs/intro.md";
    const relBytes2 = encoder.encode(relPath2);

    const parts: number[] = [];
    parts.push(0x42, 0x54, 0x52, 0x45);
    parts.push(1, 0, 0, 0);
    parts.push(2, 0, 0, 0);
    parts.push(vaultBytes.length & 0xff, (vaultBytes.length >> 8) & 0xff);
    parts.push(...vaultBytes);

    parts.push(1);
    parts.push(0, 0);
    parts.push(1, 0, 0, 0);
    parts.push(relBytes1.length & 0xff, (relBytes1.length >> 8) & 0xff);
    parts.push(...relBytes1);

    parts.push(2);
    parts.push(1, 0);
    parts.push(0, 0, 0, 0);
    parts.push(relBytes2.length & 0xff, (relBytes2.length >> 8) & 0xff);
    parts.push(...relBytes2);

    const decoded = decodeBinaryTree(new Uint8Array(parts).buffer);

    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toEqual({
      name: "docs",
      path: "docs",
      kind: "folder",
      depth: 0,
      childCount: 1,
    });
    expect(decoded[1]).toEqual({
      name: "intro.md",
      path: "docs/intro.md",
      kind: "file",
      depth: 1,
      childCount: 0,
      leafKind: "markdown",
    });
  });

  it("decodes binary BTRE version 2 with mtime and ctime", () => {
    const encoder = new TextEncoder();
    const vaultBytes = encoder.encode("/vault");
    const relBytes = encoder.encode("note.md");

    const parts: number[] = [];
    parts.push(0x42, 0x54, 0x52, 0x45);
    parts.push(2, 0, 0, 0);
    parts.push(1, 0, 0, 0);
    parts.push(vaultBytes.length, 0);
    parts.push(...vaultBytes);

    parts.push(2);
    parts.push(0, 0);
    parts.push(0, 0, 0, 0);
    parts.push(100, 0, 0, 0);
    parts.push(50, 0, 0, 0);
    parts.push(relBytes.length, 0);
    parts.push(...relBytes);

    const decoded = decodeBinaryTree(new Uint8Array(parts).buffer);

    expect(decoded).toHaveLength(1);
    expect(decoded[0]).toEqual({
      name: "note.md",
      path: "note.md",
      kind: "file",
      depth: 0,
      childCount: 0,
      leafKind: "markdown",
      mtime: 100,
      ctime: 50,
    });
  });

  it("decodes binary BTRE version 3 without vault path prefix", () => {
    const encoder = new TextEncoder();
    const pathBytes = encoder.encode("docs/intro.md");

    const parts: number[] = [];
    parts.push(0x42, 0x54, 0x52, 0x45);
    parts.push(3, 0, 0, 0);
    parts.push(1, 0, 0, 0);
    parts.push(2);
    parts.push(1, 0);
    parts.push(0, 0, 0, 0);
    parts.push(120, 0, 0, 0);
    parts.push(60, 0, 0, 0);
    parts.push(pathBytes.length, 0);
    parts.push(...pathBytes);

    const decoded = decodeBinaryTree(new Uint8Array(parts).buffer);

    expect(decoded).toHaveLength(1);
    expect(decoded[0]).toEqual({
      name: "intro.md",
      path: "docs/intro.md",
      kind: "file",
      depth: 1,
      childCount: 0,
      leafKind: "markdown",
      mtime: 120,
      ctime: 60,
    });
  });

  it("decodes v4 link keys per node", () => {
    const encoder = new TextEncoder();
    const pathBytes = encoder.encode("Record Format.excalidraw.md");
    const keys = [
      { rank: 0, key: "record format.excalidraw.md" },
      { rank: 1, key: "record format.excalidraw" },
    ];

    const parts: number[] = [];
    parts.push(0x42, 0x54, 0x52, 0x45);
    parts.push(4, 0, 0, 0);
    parts.push(1, 0, 0, 0);
    parts.push(4);
    parts.push(0, 0);
    parts.push(0, 0, 0, 0);
    parts.push(0, 0, 0, 0);
    parts.push(0, 0, 0, 0);
    parts.push(pathBytes.length, 0);
    parts.push(...pathBytes);
    parts.push(keys.length);
    for (const entry of keys) {
      const bytes = encoder.encode(entry.key);
      parts.push(entry.rank);
      parts.push(bytes.length & 0xff, (bytes.length >> 8) & 0xff);
      parts.push(...bytes);
    }

    const decodedCols = decodeTreeColumns(new Uint8Array(parts).buffer);
    expect(decodedCols.ok).toBe(true);
    if (!decodedCols.ok) return;
    expect(decodedCols.value.linkOffsets).toHaveLength(0);
    expect(decodedCols.value.linkKeyStrings).toHaveLength(0);
    expect(decodedCols.value.linkRanks).toHaveLength(0);
    expect(
      Array.from(
        decodedCols.value.linkLookups.get("record format.excalidraw.md")?.ranks ?? [],
      ),
    ).toEqual([0]);
    expect(
      Array.from(
        decodedCols.value.linkLookups.get("record format.excalidraw")?.ranks ?? [],
      ),
    ).toEqual([1]);

    const decoded = decodeBinaryTree(new Uint8Array(parts).buffer);
    expect(decoded).toHaveLength(1);
    expect(decoded[0]?.leafKind).toBe("drawing");
  });
});

describe("decodeTreeColumns", () => {
  it("builds typed columns, path map and separate row/rank link lookups", () => {
    const bytes = encodeV4([
      {
        path: "notes",
        isFolder: true,
        depth: 0,
        childCount: 2,
        mtime: 10,
      },
      {
        path: "notes/a.md",
        leafTag: 1,
        depth: 1,
        mtime: 20,
        ctime: 5,
        keys: [
          { key: "notes/a.md", rank: 0 },
          { key: "a", rank: 3 },
        ],
      },
      {
        path: "notes/b.md",
        leafTag: 1,
        depth: 1,
        keys: [{ key: "a", rank: 3 }],
      },
    ]);

    const result = decodeTreeColumns(bytes);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const columns = result.value;
    expect(columns.formatVersion).toBe(4);
    expect(columns.count).toBe(3);
    expect(columns.flags).toBeInstanceOf(Uint8Array);
    expect(columns.depth).toBeInstanceOf(Uint16Array);
    expect(columns.childCount).toBeInstanceOf(Uint32Array);
    expect(columns.mtime).toBeInstanceOf(Uint32Array);
    expect(columns.ctime).toBeInstanceOf(Uint32Array);
    expect(columns.flags[0]).toBe(1);
    expect(columns.flags[1]).toBe(2);
    expect(columns.depth[1]).toBe(1);
    expect(columns.childCount[0]).toBe(2);
    expect(columns.mtime[1]).toBe(20);
    expect(columns.ctime[1]).toBe(5);
    expect(columns.paths).toEqual(["notes", "notes/a.md", "notes/b.md"]);
    expect(columns.names).toEqual(["notes", "a.md", "b.md"]);
    expect(columns.byPath.get("notes/b.md")).toBe(2);
    expect(columns.byPath.get("missing")).toBeUndefined();
    expect(columns.linkLookupIndex.get("a")).toBeDefined();
    const lookup = columns.linkLookups.get("a");
    expect(Array.from(lookup!.rows)).toEqual([1, 2]);
    expect(Array.from(lookup!.ranks)).toEqual([3, 3]);
    expect(lookup!.rows).not.toBe(lookup!.ranks);
  });

  it("decodes Unicode, emoji and decomposed accents without losing bytes", () => {
    const paths = [
      "Café/😀 note.md",
      "Cafe\u0301/Cafe\u0301.md",
      "日本語/メモ.md",
    ];
    const result = decodeTreeColumns(
      encodeV4(
        paths.map((path) => ({
          path,
          leafTag: 1,
          keys: [{ key: path.toLowerCase(), rank: 0 }],
        })),
      ),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.paths).toEqual(paths);
    expect(result.value.names).toEqual(["😀 note.md", "Cafe\u0301.md", "メモ.md"]);
    expect(result.value.byPath.get("日本語/メモ.md")).toBe(2);
    expect(
      result.value.linkLookups.get("日本語/メモ.md")?.rows[0],
    ).toBe(2);
  });

  it("keeps duplicate paths as rows and maps the path to the last row", () => {
    const result = decodeTreeColumns(
      encodeV4([
        { path: "dup.md", leafTag: 1, keys: [{ key: "dup", rank: 1 }] },
        { path: "other.md", leafTag: 1 },
        { path: "dup.md", leafTag: 1, mtime: 9, keys: [{ key: "dup", rank: 2 }] },
      ]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.count).toBe(3);
    expect(result.value.paths.filter((p) => p === "dup.md")).toHaveLength(2);
    expect(result.value.byPath.get("dup.md")).toBe(2);
    expect(Array.from(result.value.linkLookups.get("dup")!.rows)).toEqual([0, 2]);
    expect(Array.from(result.value.linkLookups.get("dup")!.ranks)).toEqual([1, 2]);
  });

  it("orders duplicate link key rows by rank, depth and path", () => {
    const result = decodeTreeColumns(
      encodeV4([
        { path: "deep/plan.md", depth: 2, keys: [{ key: "plan", rank: 5 }] },
        { path: "a/plan.md", depth: 1, keys: [{ key: "plan", rank: 4 }] },
        { path: "z/plan.md", depth: 1, keys: [{ key: "plan", rank: 4 }] },
      ]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const lookup = result.value.linkLookups.get("plan");
    expect(Array.from(lookup!.ranks)).toEqual([4, 4, 5]);
    expect(Array.from(lookup!.rows)).toEqual([1, 2, 0]);
  });

  it("decodes unknown leaf tags to no leaf kind", () => {
    const result = decodeTreeColumns(
      encodeV4([{ path: "mystery.bin", leafTag: 9 }]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(decodeBinaryTree(encodeV4([{ path: "mystery.bin", leafTag: 9 }]))[0])
      .toMatchObject({ name: "mystery.bin", path: "mystery.bin", kind: "file" });
    expect(
      decodeBinaryTree(encodeV4([{ path: "mystery.bin", leafTag: 9 }]))[0]?.leafKind,
    ).toBeUndefined();
  });

  it("fails closed with coded errors on malformed and truncated payloads", () => {
    const valid = encodeV4([
      { path: "docs", isFolder: true, depth: 0 },
      { path: "docs/a.md", leafTag: 1, depth: 1, keys: [{ key: "a", rank: 1 }] },
    ]);

    expect(decodeTreeColumns(null)).toMatchObject({
      ok: false,
      error: { code: "tree_invalid_input" },
    });
    expect(decodeTreeColumns(new Uint8Array(0))).toMatchObject({
      ok: false,
      error: { code: "tree_truncated" },
    });
    const badMagic = valid.slice();
    badMagic[0] = 0x00;
    expect(decodeTreeColumns(badMagic)).toMatchObject({
      ok: false,
      error: { code: "tree_invalid_magic" },
    });
    const badVersion = valid.slice();
    badVersion[4] = 5;
    expect(decodeTreeColumns(badVersion)).toMatchObject({
      ok: false,
      error: { code: "tree_unsupported_version" },
    });
    const single = encodeV4([{ path: "docs", isFolder: true, childCount: 1 }]);
    expect(decodeTreeColumns(single.slice(0, single.length - 2))).toMatchObject({
      ok: false,
      error: { code: "tree_truncated" },
    });
    expect(decodeTreeColumns(valid.slice(0, valid.length - 2))).toMatchObject({
      ok: false,
      error: { code: "tree_truncated" },
    });
    const tooMany = valid.slice();
    tooMany[8] = 10;
    expect(decodeTreeColumns(tooMany)).toMatchObject({
      ok: false,
      error: { code: "tree_count_mismatch" },
    });
    const trailing = new Uint8Array(valid.length + 1);
    trailing.set(valid);
    expect(decodeTreeColumns(trailing)).toMatchObject({
      ok: false,
      error: { code: "tree_count_mismatch" },
    });
    const invalidUtf8 = encodeV4([{ path: "x", leafTag: 1 }]);
    invalidUtf8[29] = 0xff;
    expect(decodeTreeColumns(invalidUtf8)).toMatchObject({
      ok: false,
      error: { code: "tree_invalid_utf8" },
    });
    expect(
      decodeTreeColumns(
        encodeV4([
          { path: "k.md", leafTag: 1, keys: [{ key: "k", rank: 9 }] },
        ]),
      ),
    ).toMatchObject({
      ok: false,
      error: { code: "tree_invalid_link_rank" },
    });
    expect(decodeBinaryTree(new Uint8Array([1, 2, 3]))).toEqual([]);
  });

  it("fuzzes valid, truncated, mutated, and random BTRE frames without panics", () => {
    const nextRandom = (seed: number) => {
      let state = seed >>> 0;
      return (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const rand = nextRandom(0xb7e4f00d);
    const keyPool = ["a", "plan", "notes/a.md", "dup", "Café", "plan"];

    const makeTree = (maxNodes: number): TestNode[] => {
      const count = Math.floor(rand() * (maxNodes + 1));
      const nodes: TestNode[] = [];
      const folderStack: Array<{ prefix: string; depth: number }> = [];
      let serial = 0;
      for (let i = 0; i < count; i++) {
        let depth = 0;
        while (
          folderStack.length > 0 &&
          rand() < 0.45 * (1 / (folderStack.length + 1))
        ) {
          folderStack.pop();
        }
        if (folderStack.length > 0) {
          depth = folderStack[folderStack.length - 1]!.depth + 1;
        }
        const prefix =
          folderStack.length > 0
            ? `${folderStack[folderStack.length - 1]!.prefix}/`
            : "";
        const isFolder = rand() < 0.3;
        const name = isFolder
          ? `folder-${serial++}`
          : `note-${serial++}.md`;
        const path = `${prefix}${name}`;
        const keyCount = Math.floor(rand() * 4);
        const keys = Array.from({ length: keyCount }, () => ({
          key: keyPool[Math.floor(rand() * keyPool.length)]!,
          rank: Math.floor(rand() * 8),
        }));
        nodes.push({
          path,
          isFolder,
          leafTag: isFolder ? 0 : 1 + Math.floor(rand() * 5),
          depth,
          childCount: Math.floor(rand() * 5),
          mtime: Math.floor(rand() * 0xffffffff),
          ctime: Math.floor(rand() * 0xffffffff),
          keys,
        });
        if (isFolder) folderStack.push({ prefix: path, depth });
      }
      return nodes;
    };

    const assertInvariants = (columns: VaultTreeColumns): void => {
      const { count } = columns;
      expect(columns.flags).toHaveLength(count);
      expect(columns.depth).toHaveLength(count);
      expect(columns.childCount).toHaveLength(count);
      expect(columns.mtime).toHaveLength(count);
      expect(columns.ctime).toHaveLength(count);
      expect(columns.paths).toHaveLength(count);
      expect(columns.names).toHaveLength(count);
      expect(columns.linkLookupStarts).toHaveLength(
        columns.linkLookupIndex.size + 1,
      );
      expect(columns.linkLookupRows).toHaveLength(
        columns.linkLookupRanks.length,
      );
      for (let index = 0; index < count; index++) {
        expect(columns.byPath.get(columns.paths[index]!)).toBeDefined();
      }
      for (const [, lookup] of columns.linkLookups) {
        expect(lookup.rows.length).toBe(lookup.ranks.length);
        for (const row of lookup.rows) {
          expect(row).toBeLessThan(count);
        }
        for (const rank of lookup.ranks) {
          expect(rank).toBeLessThanOrEqual(7);
        }
      }
      const materialized = columnsToFlatNodes(columns);
      expect(materialized).toHaveLength(count);
      expect(decodeBinaryTree(encodeV4([]))).toEqual([]);
    };

    const referenceLookup = (nodes: TestNode[]) => {
      const buckets = new Map<string, Array<{ row: number; rank: number }>>();
      for (let row = 0; row < nodes.length; row++) {
        const node = nodes[row]!;
        for (const entry of node.keys ?? []) {
          const bucket = buckets.get(entry.key) ?? [];
          bucket.push({ row, rank: entry.rank });
          buckets.set(entry.key, bucket);
        }
      }
      const reference = new Map<string, { rows: number[]; ranks: number[] }>();
      for (const [key, entries] of buckets) {
        entries.sort((left, right) => {
          const rankDiff = left.rank - right.rank;
          if (rankDiff !== 0) return rankDiff;
          const leftNode = nodes[left.row]!;
          const rightNode = nodes[right.row]!;
          const depthDiff = (leftNode.depth ?? 0) - (rightNode.depth ?? 0);
          if (depthDiff !== 0) return depthDiff;
          return leftNode.path < rightNode.path
            ? -1
            : leftNode.path > rightNode.path
              ? 1
              : 0;
        });
        reference.set(key, {
          rows: entries.map((entry) => entry.row),
          ranks: entries.map((entry) => entry.rank),
        });
      }
      return reference;
    };

    const fingerprintColumns = (columns: VaultTreeColumns): string =>
      JSON.stringify({
        version: columns.formatVersion,
        flags: Array.from(columns.flags),
        depth: Array.from(columns.depth),
        childCount: Array.from(columns.childCount),
        mtime: Array.from(columns.mtime),
        ctime: Array.from(columns.ctime),
        paths: columns.paths,
        names: columns.names,
        links: Array.from(columns.linkLookups.keys()).map((key) => [
          key,
          Array.from(columns.linkLookups.get(key)!.rows),
          Array.from(columns.linkLookups.get(key)!.ranks),
        ]),
      });

    for (let iteration = 0; iteration < 80; iteration++) {
      const nodes = makeTree(20);
      const bytes = encodeV4(nodes);
      const first = decodeTreeColumns(bytes);
      const second = decodeTreeColumns(bytes);
      expect(first.ok).toBe(true);
      if (!first.ok || !second.ok) continue;
      const columns = first.value;
      assertInvariants(columns);
      expect(fingerprintColumns(second.value)).toBe(fingerprintColumns(columns));
      expect(columns.paths).toEqual(nodes.map((node) => node.path));
      expect(columns.depth[0]).toBe(nodes[0]?.depth ?? undefined);

      // Link lookup matches an independent map/sort reference.
      const expectedLinks = referenceLookup(nodes);
      expect(columns.linkLookups.size).toBe(expectedLinks.size);
      for (const [key, expected] of expectedLinks) {
        const actual = columns.linkLookups.get(key);
        expect(actual).toBeDefined();
        expect(Array.from(actual!.rows)).toEqual(expected.rows);
        expect(Array.from(actual!.ranks)).toEqual(expected.ranks);
      }

      // Columnar visibility matches the node-based reference for every
      // generated open-folder subset.
      const folders = nodes
        .filter((node) => node.isFolder)
        .map((node) => node.path);
      const openFolders = new Set(
        folders.filter(() => rand() < 0.5),
      );
      const columnar = Array.from(
        filterVisibleRows(columns, openFolders),
        (row) => columns.paths[row]!,
      );
      const legacy = filterVisibleTreeNodes(
        columnsToFlatNodes(columns),
        openFolders,
      ).map((node) => node.path);
      expect(columnar).toEqual(legacy);
    }

    // Every prefix of a valid tree fails closed or decodes cleanly, without throwing.
    const valid = encodeV4(makeTree(12));
    for (let length = 0; length <= valid.length; length++) {
      expect(() => decodeTreeColumns(valid.slice(0, length))).not.toThrow();
    }

    // Mutated and wholly random frames stay panic-free and keep valid shape checks.
    for (let iteration = 0; iteration < 120; iteration++) {
      const mutated = valid.slice();
      const edits = 1 + Math.floor(rand() * 4);
      for (let edit = 0; edit < edits && mutated.length > 0; edit++) {
        mutated[Math.floor(rand() * mutated.length)] = Math.floor(rand() * 256);
      }
      expect(() => decodeTreeColumns(mutated)).not.toThrow();
      expect(() => decodeBinaryTree(mutated)).not.toThrow();
      const resultA = decodeTreeColumns(mutated);
      const resultB = decodeTreeColumns(mutated);
      expect(resultA.ok).toBe(resultB.ok);
      if (resultA.ok && resultB.ok) {
        assertInvariants(resultA.value);
        expect(fingerprintColumns(resultA.value)).toBe(
          fingerprintColumns(resultB.value),
        );
      } else if (!resultA.ok && !resultB.ok) {
        expect(resultA.error).toEqual(resultB.error);
      }
    }

    for (let iteration = 0; iteration < 120; iteration++) {
      const length = Math.floor(rand() * 160);
      const bytes = new Uint8Array(length);
      for (let index = 0; index < length; index++) {
        bytes[index] = Math.floor(rand() * 256);
      }
      if (length >= 4 && rand() < 0.5) {
        bytes[0] = 0x42;
        bytes[1] = 0x54;
        bytes[2] = 0x52;
        bytes[3] = 0x45;
      }
      expect(() => decodeTreeColumns(bytes)).not.toThrow();
      expect(() => decodeBinaryTree(bytes)).not.toThrow();
      const result = decodeTreeColumns(bytes);
      if (result.ok) assertInvariants(result.value);
    }
  });

  it("decodes a 25k-node BTRE into columns and visible rows quickly", () => {
    const nodes: TestNode[] = [];
    for (let i = 0; i < 25_000; i++) {
      const folder = i % 100 === 0;
      const folderIndex = Math.floor(i / 100);
      const path = folder
        ? `folder-${folderIndex}`
        : `folder-${folderIndex}/note-${i}.md`;
      nodes.push({
        path,
        isFolder: folder,
        leafTag: folder ? 0 : 1,
        depth: folder ? 0 : 1,
        childCount: folder ? 1 : 0,
        mtime: 1_700_000_000 + i,
        keys: folder
          ? [{ key: path, rank: 0 }]
          : [
              { key: path.toLowerCase(), rank: 0 },
              { key: `note-${i}`, rank: 2 },
            ],
      });
    }
    const bytes = encodeV4(nodes);
    const started = performance.now();
    const decoded = decodeTreeColumns(bytes);
    const elapsed = performance.now() - started;
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.value.count).toBe(25_000);
    expect(decoded.value.flags.byteLength).toBe(25_000);
    expect(decoded.value.mtime.byteLength).toBe(25_000 * 4);
    expect(decoded.value.byPath.size).toBeGreaterThan(0);
    expect(decoded.value.linkLookups.size).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(5_000);
  });
});
