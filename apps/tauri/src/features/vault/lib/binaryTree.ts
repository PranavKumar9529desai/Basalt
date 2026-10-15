import type { FlatTreeNode } from "../types";

/**
 * Decodes the compact binary flat tree ("BTRE" magic) received via binary IPC.
 * Replaces monolithic 8MB JSON payloads with a ~550KB typed array scan.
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

  if (u8.byteLength < 14) return [];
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
  const vaultLen = view.getUint16(12, true);
  let offset = 14;
  if (offset + vaultLen > u8.byteLength) return [];

  const rawVaultPath = decoder.decode(u8.subarray(offset, offset + vaultLen));
  offset += vaultLen;
  const vaultPath = rawVaultPath.replace(/[/\\]+$/, "");
  const prefix = vaultPath ? `${vaultPath}/` : "";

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
    if (version === 2) {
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

    let leafKind: string | undefined;
    if (leafTag === 1) leafKind = "markdown";
    else if (leafTag === 2) leafKind = "drawing";
    else if (leafTag === 3) leafKind = "canvas";
    else if (leafTag === 4) leafKind = "kanban";
    else if (leafTag === 5) leafKind = "calendar";
    else if (leafTag === 6) {
      const customLen = view.getUint16(offset, true);
      offset += 2;
      leafKind = decoder.decode(u8.subarray(offset, offset + customLen));
      offset += customLen;
    }

    const slashIdx = Math.max(
      relPath.lastIndexOf("/"),
      relPath.lastIndexOf("\\"),
    );
    const name = slashIdx === -1 ? relPath : relPath.slice(slashIdx + 1);
    const path = `${prefix}${relPath}`;

    nodes.push({
      name,
      path,
      relPath,
      kind: isFolder ? "folder" : "file",
      depth,
      childCount,
      ...(leafKind ? { leafKind } : {}),
      ...(mtime !== undefined ? { mtime } : {}),
      ...(ctime !== undefined ? { ctime } : {}),
    });
  }

  return nodes;
}
