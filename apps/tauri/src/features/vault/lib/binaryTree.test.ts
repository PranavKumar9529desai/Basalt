import { describe, expect, it } from "vitest";
import { decodeBinaryTree } from "./binaryTree";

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

    // Build binary buffer
    const parts: number[] = [];
    // Magic: "BTRE"
    parts.push(0x42, 0x54, 0x52, 0x45);
    // Version: 1 (u32 LE)
    parts.push(1, 0, 0, 0);
    // Count: 2 (u32 LE)
    parts.push(2, 0, 0, 0);
    // Vault len (u16 LE)
    parts.push(vaultBytes.length & 0xff, (vaultBytes.length >> 8) & 0xff);
    // Vault bytes
    parts.push(...vaultBytes);

    // Node 1: folder "docs", depth 0, childCount 1
    // flags: is_folder (1) | (leaf_tag 0 << 1) = 1
    parts.push(1);
    // depth 0
    parts.push(0, 0);
    // childCount 1
    parts.push(1, 0, 0, 0);
    // relLen
    parts.push(relBytes1.length & 0xff, (relBytes1.length >> 8) & 0xff);
    parts.push(...relBytes1);

    // Node 2: file "docs/intro.md", depth 1, childCount 0, leafTag 1 (markdown)
    // flags: is_file (0) | (leaf_tag 1 << 1) = 2
    parts.push(2);
    // depth 1
    parts.push(1, 0);
    // childCount 0
    parts.push(0, 0, 0, 0);
    // relLen
    parts.push(relBytes2.length & 0xff, (relBytes2.length >> 8) & 0xff);
    parts.push(...relBytes2);

    const buffer = new Uint8Array(parts).buffer;
    const decoded = decodeBinaryTree(buffer);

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
    // Magic
    parts.push(0x42, 0x54, 0x52, 0x45);
    // Version 2
    parts.push(2, 0, 0, 0);
    // Count: 1
    parts.push(1, 0, 0, 0);
    // Vault len
    parts.push(vaultBytes.length, 0);
    parts.push(...vaultBytes);

    // Node: file, leafKind 1
    parts.push(2); // is_file (0) | (1 << 1)
    parts.push(0, 0); // depth 0
    parts.push(0, 0, 0, 0); // childCount 0
    parts.push(100, 0, 0, 0); // mtime 100
    parts.push(50, 0, 0, 0); // ctime 50
    parts.push(relBytes.length, 0); // relLen
    parts.push(...relBytes);

    const buffer = new Uint8Array(parts).buffer;
    const decoded = decodeBinaryTree(buffer);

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
    // Magic: "BTRE"
    parts.push(0x42, 0x54, 0x52, 0x45);
    // Version 3
    parts.push(3, 0, 0, 0);
    // Count: 1
    parts.push(1, 0, 0, 0);

    // Node: file, leafKind 1 (markdown)
    parts.push(2); // flags: is_file (0) | (1 << 1)
    parts.push(1, 0); // depth 1
    parts.push(0, 0, 0, 0); // childCount 0
    parts.push(120, 0, 0, 0); // mtime 120
    parts.push(60, 0, 0, 0); // ctime 60
    parts.push(pathBytes.length, 0); // pathLen
    parts.push(...pathBytes);

    const buffer = new Uint8Array(parts).buffer;
    const decoded = decodeBinaryTree(buffer);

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
});
