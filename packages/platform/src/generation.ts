let activeGeneration = 0;

export function snapshotGeneration(): number {
  return activeGeneration;
}

/**
 * Adopt the generation the core reports.
 *
 * Monotonic: an out-of-order event, or the lower epoch a respawned core starts
 * from, cannot roll the counter back. A rollback would let a response from the
 * superseded generation pass the renderer's stale check, which is the exact
 * reordering the stamp exists to refuse.
 */
export function adoptGeneration(generation: number): void {
  if (!Number.isFinite(generation) || generation <= activeGeneration) return;
  activeGeneration = generation;
}

/** Adopt the generation carried by a core event or response payload, if any. */
export function adoptGenerationFromPayload(payload: unknown): void {
  if (!payload || typeof payload !== "object") return;
  const generation = (payload as { generation?: unknown }).generation;
  if (typeof generation === "number") adoptGeneration(generation);
}

export function advanceGeneration(): number {
  activeGeneration += 1;
  return activeGeneration;
}
