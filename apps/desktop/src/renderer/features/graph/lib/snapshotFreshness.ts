//! Freshness short-circuit for graph snapshots (ADR-0140 decision 50).
//!
//! Every vault batch schedules a `get_graph` reload. The snapshot bytes are
//! compared against the last committed snapshot before decoding: an unchanged
//! snapshot skips the decode, the adjacency rebuild, the sim reseed, and the
//! re-cool entirely. A changed snapshot still updates through the normal path.

/**
 * Exact byte equality for two snapshot payloads. Length first, then a
 * word-wise compare where alignment allows (bulk payloads are usually
 * buffer-aligned), falling back to a byte loop for offset views. Exact
 * comparison — not a hash — so an unchanged verdict cannot be a collision.
 */
export function snapshotBytesEqual(
  a: Uint8Array | null | undefined,
  b: Uint8Array | null | undefined,
): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.byteLength !== b.byteLength) return false;
  const len = a.byteLength;
  if (
    len >= 4 &&
    a.byteOffset % 4 === 0 &&
    b.byteOffset % 4 === 0
  ) {
    const aw = new Uint32Array(a.buffer, a.byteOffset, len >> 2);
    const bw = new Uint32Array(b.buffer, b.byteOffset, len >> 2);
    for (let i = 0; i < aw.length; i++) {
      if (aw[i] !== bw[i]) return false;
    }
    const tail = len - (len >> 2) * 4;
    for (let i = len - tail; i < len; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
