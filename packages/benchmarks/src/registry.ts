/**
 * Frontend benchmark registry (ADR-018-style): each measurable leaf surface
 * (search modal, graph, canvas, drawing) registers a lazy entry here; the
 * app layer turns them into `dev:bench:<id>` palette commands + `dev:bench:all`.
 *
 * Entries are lazy — `load()` dynamically imports the feature's spec, so
 * plain prod builds never load benchmark code (registration itself is gated
 * by `DEV || __VITE_BENCH__` in the app layer).
 */
import type { BenchmarkEntry } from "./spec";

const entries = new Map<string, BenchmarkEntry>();

export function registerBenchmark(entry: BenchmarkEntry): void {
  if (entries.has(entry.id)) {
    throw new Error(`duplicate benchmark entry: ${entry.id}`);
  }
  entries.set(entry.id, entry);
}

export function getBenchmarks(): BenchmarkEntry[] {
  return [...entries.values()];
}
