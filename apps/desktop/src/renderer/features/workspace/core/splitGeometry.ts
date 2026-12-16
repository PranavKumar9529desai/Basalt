/** Pixel floor for a pane during a sash drag (Obsidian `resizeItemsByDiff`). */
const MIN_RESIZE_PX = 200;

/**
 * Percent shares for a split's children: explicit dimensions keep their
 * proportion, null dimensions share the remainder (scaled to an equal
 * split when the explicit sum already fills the parent).
 */
export function childSharesOf(
  children: readonly { dimension: number | null }[],
): number[] {
  const valid = children.map((child) => {
    const v = child.dimension;
    return v !== null && Number.isFinite(v) && v > 0 ? v : null;
  });
  const explicitSum = valid.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const nullCount = valid.filter((v) => v === null).length;
  if (nullCount === 0) {
    return explicitSum > 0
      ? valid.map((v) => ((v ?? 0) / explicitSum) * 100)
      : valid.map(() => (valid.length > 0 ? 100 / valid.length : 0));
  }
  if (explicitSum >= 100 && valid.length > 0) {
    const explicitCount = valid.length - nullCount;
    const targetExplicit = 100 * (explicitCount / valid.length);
    const equalShare = (100 - targetExplicit) / nullCount;
    return valid.map((v) =>
      v !== null ? (v / explicitSum) * targetExplicit : equalShare,
    );
  }
  const equalShare = Math.max(0, 100 - explicitSum) / nullCount;
  return valid.map((v) => (v !== null ? v : equalShare));
}

/**
 * Percent shares after dragging the sash after `handleIndex` by
 * `deltaPx` along an axis of `totalPx`, computed from the drag-start
 * shares. Positive delta moves the sash toward higher indexes. The
 * result sums to 100. Obsidian snapshots every sibling, then
 * shrinks/grows whole sides nearest-first: a shrinking pane stops at
 * MIN_RESIZE_PX and the leftover diff cascades to the next sibling,
 * with the growing side capped by what actually moved. Working in
 * pixels keeps the floor absolute for nested splits (5% of a 400px
 * parent would crush a pane to 20px); a total below MIN_RESIZE_PX per
 * child returns proportional shares with the floor unattainable.
 */
export function dragChildShares(
  shares: readonly number[],
  handleIndex: number,
  deltaPx: number,
  totalPx: number,
): number[] {
  if (deltaPx === 0 || totalPx <= 0) return [...shares];
  const originalSizes = shares.map((share) => (share / 100) * totalPx);
  const sizes = [...originalSizes];
  const leftIndices = Array.from(
    { length: handleIndex + 1 },
    (_, i) => i,
  ).reverse();
  const rightIndices = Array.from(
    { length: originalSizes.length - handleIndex - 1 },
    (_, i) => handleIndex + 1 + i,
  );
  const resizeItemsByDiff = (
    indices: readonly number[],
    diff: number,
    dir: 1 | -1,
  ): number => {
    let remaining = diff;
    let moved = 0;
    for (const idx of indices) {
      const original = originalSizes[idx] ?? 0;
      const target = Math.max(MIN_RESIZE_PX, original - remaining * dir);
      const actual = original - target;
      remaining -= actual * dir;
      moved += Math.abs(actual);
      sizes[idx] = target;
    }
    return moved;
  };
  if (deltaPx > 0) {
    const moved = resizeItemsByDiff(rightIndices, deltaPx, 1);
    resizeItemsByDiff(leftIndices, Math.min(deltaPx, moved), -1);
  } else {
    const moved = resizeItemsByDiff(leftIndices, deltaPx, -1);
    resizeItemsByDiff(rightIndices, -Math.min(-deltaPx, moved), 1);
  }
  const sum = sizes.reduce((acc, size) => acc + size, 0);
  return sum > 0 ? sizes.map((size) => (size / sum) * 100) : [...shares];
}
