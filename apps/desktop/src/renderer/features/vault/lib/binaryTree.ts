import { basename } from "@workspace/ui";
import type { DocumentKind } from "@workspace/views";
import type { FlatTreeNode, LinkKeyEntry } from "../types";

const LEAF_KIND_BY_TAG: Record<number, DocumentKind | undefined> = {
  1: "markdown",
  2: "drawing",
  3: "canvas",
  4: "kanban",
  5: "calendar",
};

/**
 * Decodes the compact binary flat tree ("BTRE" magic) received via binary IPC.
 * Replaces monolithic 8MB JSON payloads with a typed array scan.
 *
 * v4 appends each node's ranked wikilink spellings (`node.linkKeys`) — the
 * single source of link identity, computed in Rust.
 */
export function decodeBinaryTree(data: unknown): FlatTreeNode[] {
  if (Array.isArray(data)) {
    return data as FlatTreeNode[];
  }
  if (!data || typeof data !== "object") {
    return [];
  }

  let u8: Uint8Array;
  if (data instanceof ArrayBuffer) {
    u8 = new Uint8Array(data);
  } else if (ArrayBuffer.isView(data)) {
    u8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  } else {
    return [];
  }

  if (u8.byteLength < 12) return [];
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const decoder = new TextDecoder();

  // Validate magic "BTRE"
  const m0 = u8[0];
  const m1 = u8[1];
  const m2 = u8[2];
  const m3 = u8[3];
  if (m0 !== 0x42 || m1 !== 0x54 || m2 !== 0x52 || m3 !== 0x45) {
    return [];
  }
  const version = view.getUint32(4, true);
  const count = view.getUint32(8, true);

  let offset = 12;
  if (version === 1 || version === 2) {
    if (u8.byteLength < 14) return [];
    const vaultLen = view.getUint16(12, true);
    offset = 14 + vaultLen;
    if (offset > u8.byteLength) return [];
  }
  const nodes: FlatTreeNode[] = [];
  for (let i = 0; i < count; i++) {
    if (offset >= u8.byteLength) break;
    const flags = u8[offset++];
    const isFolder = (flags & 1) !== 0;
    const leafTag = flags >> 1;

    const depth = view.getUint16(offset, true);
    offset += 2;

    const childCount = view.getUint32(offset, true);
    offset += 4;

    let mtime: number | undefined;
    let ctime: number | undefined;
    if (version >= 2) {
      const m = view.getUint32(offset, true);
      offset += 4;
      const c = view.getUint32(offset, true);
      offset += 4;
      if (m > 0) mtime = m;
      if (c > 0) ctime = c;
    }
    const relLen = view.getUint16(offset, true);
    offset += 2;
    const relPath = decoder.decode(u8.subarray(offset, offset + relLen));
    offset += relLen;

    const leafKind = LEAF_KIND_BY_TAG[leafTag];
    // Tags 6+ are never written by the Rust encoder; unknown tags decode to undefined.

    const name = basename(relPath);
    const path = relPath;

    // v4: the node's own wikilink spellings, ranked. The renderer resolves
    // links by these keys only — no extension rules live on this side.
    let linkKeys: LinkKeyEntry[] | undefined;
    if (version >= 4) {
      const keyCount = offset < u8.byteLength ? u8[offset++]! : 0;
      const entries: LinkKeyEntry[] = [];
      for (let k = 0; k < keyCount; k++) {
        if (offset + 3 > u8.byteLength) break;
        const rank = u8[offset++]!;
        const keyLen = view.getUint16(offset, true);
        offset += 2;
        if (offset + keyLen > u8.byteLength) break;
        entries.push({
          key: decoder.decode(u8.subarray(offset, offset + keyLen)),
          rank,
        });
        offset += keyLen;
      }
      linkKeys = entries;
    }

    nodes.push({
      name,
      path,
      kind: isFolder ? "folder" : "file",
      depth,
      childCount,
      leafKind,
      mtime,
      ctime,
      linkKeys,
    });
  }

  return nodes;
}
