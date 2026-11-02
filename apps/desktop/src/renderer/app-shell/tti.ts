/**
 * Re-export TTI instrumentation from shared/benchmarks/tti.
 * Preserves the existing app-shell import surface while keeping shared benchmark
 * code downward-compliant (shared never imports app-shell).
 */
export * from "../shared/benchmarks/tti";
