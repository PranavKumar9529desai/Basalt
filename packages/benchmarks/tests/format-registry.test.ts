import { describe, expect, it } from "vitest";
import { formatBenchmarkReport, formatBenchmarkSummary } from "../src/format";
import { getBenchmarks, registerBenchmark } from "../src/registry";
import type { StatRow } from "../src/harness";

const row = (overrides: Partial<StatRow> = {}): StatRow => ({
  tier: "25k",
  phase: "keystroke",
  n: 20,
  meanMs: 1.5,
  p50Ms: 1.2,
  p95Ms: 3.1,
  maxMs: 8.4,
  ...overrides,
});

describe("formatBenchmarkReport", () => {
  it("renders every stat column", () => {
    const md = formatBenchmarkReport("Search modal", [row()]);
    expect(md).toContain("| tier | phase | n | mean | p50 | p95 | max |");
    expect(md).toContain(
      "| 25k | keystroke | 20 | 1.50 | 1.20 | 3.10 | 8.40 |",
    );
    expect(md).toContain("# Search modal — benchmark");
  });

  it("describes commitP50 neutrally for the post-React renderer", () => {
    const md = formatBenchmarkReport("Search modal", [row()]);
    expect(md).toContain(
      "- commitP50 = synchronous interaction commit only, before deferred effects",
    );
    expect(md).not.toContain("React render+commit");
  });

  it("adds commitP50 column only when a row carries it", () => {
    const md = formatBenchmarkReport("Search modal", [
      row({ commitP50Ms: 0.9 }),
    ]);
    expect(md).toContain("commitP50");
    expect(md).toContain("| 25k | keystroke | 0.90 | 20 |");
  });

  it("omits optional columns when absent", () => {
    const md = formatBenchmarkReport(
      "Graph view",
      [row({ tier: undefined, note: "alpha settled" })],
      ["note line"],
    );
    expect(md).not.toContain("| tier |");
    expect(md).toContain("| note |");
    expect(md).toContain("- note line");
  });
});

describe("formatBenchmarkSummary", () => {
  it("flags the worst interaction p95 when it exceeds the budget", () => {
    const md = formatBenchmarkSummary([
      {
        id: "graph",
        name: "Graph",
        rows: [row({ phase: "pan", p95Ms: 40, kind: "interaction" })],
      },
    ]);
    expect(md).toContain("| graph | pan → 40.00ms ⚠ over budget (33ms) |");
  });

  it("does not flag a p95 that only sits at the one-frame measurement floor", () => {
    // paint = dispatch → next painted frame, so ~16.7ms means "inside one
    // frame"; the default yardstick is two frames.
    const md = formatBenchmarkSummary([
      {
        id: "graph",
        name: "Graph",
        rows: [row({ phase: "pan", p95Ms: 24.1, kind: "interaction" })],
      },
    ]);
    expect(md).toContain("| graph | pan → 24.10ms |");
    expect(md).not.toContain("⚠");
  });

  it("does NOT flag cold-open mounts against the interaction frame budget", () => {
    const md = formatBenchmarkSummary([
      {
        id: "note-open",
        name: "Note open",
        rows: [row({ phase: "open-cold", p95Ms: 242.1, kind: "mount" })],
      },
    ]);
    // Mount-only surface: falls back to its worst row, never ⚠.
    expect(md).toContain("| note-open | open-cold → 242.10ms |");
    expect(md).not.toContain("⚠");
  });

  it("leaves in-budget verdicts unflagged", () => {
    const md = formatBenchmarkSummary([
      { id: "search", name: "Search", rows: [row()] },
    ]);
    expect(md).toContain("| search | keystroke → 3.10ms |");
    expect(md).not.toContain("⚠");
  });

  it("rows without commitP50 keep their cells aligned under the shared header", () => {
    // Regression: an async row dropped its commit cell while the header kept
    // the column, so `n` printed under commitP50 in every graph/canvas table.
    const md = formatBenchmarkReport("Graph", [
      row({ phase: "pan", kind: "interaction", commitP50Ms: 0.4, p95Ms: 17.1 }),
      row({ phase: "drag", kind: "interaction", p95Ms: 24.6 }),
    ]);
    expect(md).toContain(
      "| tier | phase | commitP50 | n | mean | p50 | p95 | max |",
    );
    expect(md).toContain("| 25k | pan | 0.40 | 20 |");
    // Empty commitP50 cell, then n=20 — not n shifted into the commit column.
    expect(md).toContain("| 25k | drag |  | 20 |");
  });

  it("marks failed phases in the verdict and lists them separately", () => {
    const md = formatBenchmarkSummary([
      {
        id: "graph",
        name: "Graph",
        rows: [
          row({ phase: "pan", kind: "interaction", p95Ms: 17.1 }),
          row({
            phase: "drag",
            kind: "interaction",
            failed: true,
            n: 0,
            meanMs: 0,
            p50Ms: 0,
            p95Ms: 0,
            maxMs: 0,
            note: "ERROR: frame timeout after 30000ms",
          }),
        ],
      },
    ]);
    expect(md).toContain(
      "| graph | ⛔ FAILED: drag — ERROR: frame timeout after 30000ms |",
    );
    expect(md).toContain("## ⛔ Failed phases");
    expect(md).toContain("frame timeout after 30000ms");
  });

  it("judges a phase against its own budget, not one frame", () => {
    const md = formatBenchmarkSummary([
      {
        id: "theme-carousel",
        name: "Theme carousel",
        // 10 taps legitimately span ~10 frames: 120ms is inside its budget.
        rows: [
          row({
            phase: "tap-storm",
            kind: "interaction",
            p95Ms: 120,
            budgetMs: 183,
          }),
        ],
      },
    ]);
    expect(md).toContain("| theme-carousel | tap-storm → 120.00ms |");
  });

  it("surfaces a contaminated run instead of publishing throttled numbers", () => {
    const md = formatBenchmarkSummary([
      {
        id: "search",
        name: "Search",
        rows: [
          row({ phase: "nav-same-file", kind: "interaction", p95Ms: 1006 }),
        ],
        notes: [
          "CONTAMINATED: frame cadence 1002ms (> 40ms) — numbers measure the host",
        ],
      },
    ]);
    expect(md).toContain("## ⚠ CONTAMINATED RUN");
    expect(md).toContain("| search | 1002ms");
  });
});

describe("registry", () => {
  const mk = (id: string) => ({
    id,
    name: id,
    load: async () => ({
      run: async () => ({ rows: [] }),
    }),
  });

  it("replaces an entry with the same id so repeated registration is harmless", () => {
    registerBenchmark(mk("test-dup"));
    const replacement = { ...mk("test-dup"), name: "replacement" };
    registerBenchmark(replacement);
    expect(getBenchmarks().filter((entry) => entry.id === "test-dup")).toEqual([
      replacement,
    ]);
  });

  it("returns entries in registration order", () => {
    registerBenchmark(mk("test-first"));
    registerBenchmark(mk("test-second"));
    expect(getBenchmarks().map((e) => e.id)).toEqual(
      expect.arrayContaining(["test-first", "test-second"]),
    );
  });
});
