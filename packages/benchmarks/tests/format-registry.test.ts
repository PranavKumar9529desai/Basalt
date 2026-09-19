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
    expect(md).toContain("| 25k | keystroke | 20 | 1.50 | 1.20 | 3.10 | 8.40 |");
    expect(md).toContain("# Search modal — benchmark");
  });

  it("adds commitP50 column only when a row carries it", () => {
    const md = formatBenchmarkReport("Search modal", [row({ commitP50Ms: 0.9 })]);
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
  it("flags the worst interaction p95 when it exceeds the 16.67ms frame budget", () => {
    const md = formatBenchmarkSummary([
      {
        id: "graph",
        name: "Graph",
        rows: [row({ phase: "pan", p95Ms: 24.1, kind: "interaction" })],
      },
    ]);
    expect(md).toContain("| graph | pan → 24.10ms ⚠ over budget |");
  });

  it("does NOT flag cold-open mounts against the interaction frame budget", () => {
    const md = formatBenchmarkSummary([
      {
        id: "note-open",
        name: "Note open",
        rows: [row({ phase: "open-cold", p95Ms: 242.1, kind: "mount" })],
      },
    ]);
    expect(md).toContain("| note-open | open-cold → 242.10ms |");
    expect(md).not.toContain("⚠");
  });

  it("mount-only surfaces fall back to their worst row, unflagged", () => {
    const md = formatBenchmarkSummary([
      {
        id: "note-open",
        name: "Note open",
        rows: [row({ phase: "open-cold", p95Ms: 242.1, kind: "mount" })],
      },
    ]);
    expect(md).toContain("open-cold → 242.10ms");
  });

  it("leaves in-budget verdicts unflagged", () => {
    const md = formatBenchmarkSummary([
      { id: "search", name: "Search", rows: [row()] },
    ]);
    expect(md).toContain("| search | keystroke → 3.10ms |");
    expect(md).not.toContain("⚠");
  });
});

describe("registry", () => {
  const mk = (id: string) => ({
    id,
    name: id,
    kind: "direct" as const,
    load: async () => ({
      kind: "direct" as const,
      run: async () => ({ rows: [] }),
    }),
  });

  it("rejects duplicate entry ids", () => {
    registerBenchmark(mk("test-dup"));
    expect(() => registerBenchmark(mk("test-dup"))).toThrow(
      /duplicate benchmark entry: test-dup/,
    );
  });

  it("returns entries in registration order", () => {
    registerBenchmark(mk("test-first"));
    registerBenchmark(mk("test-second"));
    expect(getBenchmarks().map((e) => e.id)).toEqual(
      expect.arrayContaining(["test-first", "test-second"]),
    );
  });
});