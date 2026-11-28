let activeGeneration = 0;

export function snapshotGeneration(): number {
  return activeGeneration;
}

export function adoptGeneration(generation: number): void {
  activeGeneration = generation;
}

export function advanceGeneration(): number {
  activeGeneration += 1;
  return activeGeneration;
}
