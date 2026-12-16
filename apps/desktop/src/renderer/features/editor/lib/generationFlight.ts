import { SingleFlight } from "@workspace/ui";

/**
 * Generation-stamped single-flight for note reads (ADR-0140 decision 55).
 *
 * A write invalidates its path after the write resolves (see the save
 * wrappers in `noteIO.ts`); invalidation bumps the path's generation. A
 * flight started under an older generation loops onto a fresh read instead
 * of delivering its result once the generation has moved on, and a caller
 * arriving after the bump starts a new flight rather than joining the
 * stale one still settling in the background. The pairing this prevents:
 * a reconcile read joining a pre-write flight, then pairing its stale
 * content with the fresh CAS rev the write just committed.
 */
export class GenerationFlight<T> {
  private flight = new SingleFlight<T>();
  private keyGenerations = new Map<string, number>();
  private entryGenerations = new Map<string, string>();
  private epoch = 0;

  private generationOf(key: string): string {
    return `${this.epoch}:${this.keyGenerations.get(key) ?? 0}`;
  }

  invalidate(key?: string): void {
    if (key === undefined) {
      this.epoch += 1;
      this.keyGenerations.clear();
      this.entryGenerations.clear();
      this.flight.clear();
      return;
    }
    this.keyGenerations.set(key, (this.keyGenerations.get(key) ?? 0) + 1);
    this.entryGenerations.delete(key);
    this.flight.forget(key);
  }

  async do(key: string, fn: () => Promise<T>): Promise<T> {
    for (;;) {
      const generation = this.generationOf(key);
      if (
        this.flight.isExecuting(key) &&
        this.entryGenerations.get(key) !== generation
      ) {
        // A flight from an older generation is still settling: evict it so
        // this caller starts (or joins) a flight under the current one.
        this.flight.forget(key);
        this.entryGenerations.delete(key);
      }
      if (!this.flight.isExecuting(key)) {
        this.entryGenerations.set(key, generation);
      }
      const joinedGeneration = this.entryGenerations.get(key) ?? generation;
      let value: T;
      try {
        value = await this.flight.do(key, fn);
      } catch (err) {
        if (this.entryGenerations.get(key) === joinedGeneration) {
          this.entryGenerations.delete(key);
        }
        if (this.generationOf(key) !== joinedGeneration) continue;
        throw err;
      }
      if (joinedGeneration === this.generationOf(key)) {
        // Settled under the current generation: drop the entry so it cannot
        // outlive the flight. Guarded on no newer flight executing, so a
        // caller that started one before a joined caller resumed keeps its
        // entry.
        if (
          !this.flight.isExecuting(key) &&
          this.entryGenerations.get(key) === joinedGeneration
        ) {
          this.entryGenerations.delete(key);
        }
        return value;
      }
      // Invalidated mid-read (a write landed): the result is stale, loop
      // onto a fresh read under the current generation.
      if (this.entryGenerations.get(key) === joinedGeneration) {
        this.entryGenerations.delete(key);
      }
    }
  }
}
