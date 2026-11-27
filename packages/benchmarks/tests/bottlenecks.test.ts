/**
 * Top Bottlenecks + machine-readable snapshot — ranking, deltas, and raw-value
 * integrity against a previous summary payload.
 */
import { describe, expect, it } from "vitest";
import {
  buildBottlenecks,
  buildSummarySnapshot,
  formatBenchmarkSummary,
  formatSummarySnapshot,
  type BenchmarkSection,
  type BenchmarkSummarySnapshot,
} from "../src";

function row(overrides: Partial<import("../src").StatRow> = {}) {
  return {
    tier: "25k",
    phase: "keystroke",
    n: 20,
    meanMs: 1.5,
    p50Ms: 1.2,
    p95Ms: 3.1,
    maxMs: 8.4,
    ...overrides,
  };
}

const sections: BenchmarkSection[] = [
  {
    id: "graph",
    name: "Graph",
    rows: [
      row({ phase: "pan", kind: "interaction", p95Ms: 40, commitP50Ms: 2.5 }),
      row({ phase: "in-budget", kind: "interaction", p95Ms: 20 }),
      row({
        phase: "crash",
        kind: "interaction",
        failed: true,
        n: 0,
        p95Ms: 0,
        note: "ERROR: crash",
      }),
    ],
  },
  {
    id: "note-open",
    name: "Note open",
    rows: [
      row({
        phase: "open-cold",
        kind: "mount",
        p95Ms: 242,
        budgetMs: 120,
      }),
      row({ phase: "boot", kind: "point", n: 1, p95Ms: 900 }),
    ],
  },
];

describe("Top Bottlenecks", () => {
  it("ranks over-budget interactions and slow mounts by severity", () => {
    const findings = buildBottlenecks(sections);
    expect(findings.map((f) => f.phase)).toEqual(["open-cold", "pan"]);
    expect(findings[0]?.severity).toBeCloseTo(242 / 120, 5);
    expect(findings[1]?.severity).toBeCloseTo(40 / 33.34, 1);
  });

  it("prepends the ranked section to the combined summary", () => {
    const md = formatBenchmarkSummary(sections, { generatedAt: "fixed" });
    expect(md.indexOf("Top Bottlenecks")).toBeLessThan(
      md.indexOf("Worst p95 per surface"),
    );
    expect(md).toContain("| 1 | note-open | open-cold | 242.00ms | 120ms |");
    expect(md).toContain("| 2 | graph | pan | 40.00ms |");
    expect(md).not.toMatch(/\|\s*[12]\s*\|\s*(?:graph \| crash|note-open \| boot)/);
  });

  it("shows a delta against the previous snapshot without changing raw values", () => {
    const previous: BenchmarkSummarySnapshot = {
      version: 1,
      generatedAt: "earlier",
      bottlenecks: [
        {
          surface: "graph",
          phase: "pan",
          kind: "interaction",
          p95Ms: 30,
          budgetMs: 33.34,
          severity: 0.9,
        },
      ],
      sections: [],
    };
    const snapshot = buildSummarySnapshot(sections, { previous });
    const pan = snapshot.bottlenecks.find((f) => f.phase === "pan");
    expect(pan?.deltaMs).toBeCloseTo(10, 5);
    const md = formatBenchmarkSummary(sections, { snapshot });
    expect(md).toContain("+10.00ms");
    const original = sections[0]?.rows[0];
    expect(original).toMatchObject({ p50Ms: 1.2, p95Ms: 40, maxMs: 8.4 });
    expect(snapshot.sections[0]?.rows[0]).toEqual(original);
  });

  it("ranks a collapsed p95 by median, publishes the raw max, and excludes point rows", () => {
    const outlierAndSteady: BenchmarkSection[] = [
      {
        id: "editor-typing",
        name: "Editor typing",
        rows: [
          row({
            phase: "one-outlier",
            kind: "interaction",
            n: 15,
            p50Ms: 40,
            p95Ms: 9000,
            maxMs: 9000,
            budgetMs: 16.67,
          }),
          row({
            phase: "repeatable",
            kind: "interaction",
            n: 15,
            p50Ms: 60,
            p95Ms: 80,
            maxMs: 80,
            budgetMs: 16.67,
          }),
          row({
            phase: "point",
            kind: "point",
            n: 1,
            p50Ms: 5000,
            p95Ms: 5000,
            maxMs: 5000,
            budgetMs: 16.67,
          }),
        ],
      },
    ];

    const findings = buildBottlenecks(outlierAndSteady);
    expect(findings.map((f) => f.phase)).toEqual([
      "repeatable",
      "one-outlier",
    ]);
    expect(findings[1]).toMatchObject({
      basis: "median",
      basisMs: 40,
      n: 15,
      maxMs: 9000,
      p95Ms: 9000,
    });
    expect(findings.find((f) => f.phase === "point")).toBeUndefined();

    const md = formatBenchmarkSummary(outlierAndSteady, {
      generatedAt: "fixed",
    });
    expect(md).toContain("p95 = max (nearest-rank at n=15)");
    expect(md).toContain("raw max = 9000.00ms");
  });

  it("includes over-budget editor-* interaction rows and excludes point rows", () => {
    const editorAndGraph: BenchmarkSection[] = [
      {
        id: "editor-typing",
        name: "Editor typing",
        rows: [
          row({
            tier: "heavy-mixed:1MB",
            phase: "prose-type",
            kind: "interaction",
            p95Ms: 274.7,
            budgetMs: 16.67,
          }),
        ],
      },
      {
        id: "editor-layout",
        name: "Editor layout",
        rows: [
          row({
            tier: "100KB",
            phase: "layout:blocks",
            kind: "interaction",
            p95Ms: 336.3,
            budgetMs: 16.67,
          }),
        ],
      },
      {
        id: "editor-isolation",
        name: "Editor isolation",
        rows: [
          row({
            tier: "cold:100KB",
            phase: "cold-edit",
            kind: "interaction",
            p95Ms: 80.5,
            budgetMs: 16.67,
          }),
        ],
      },
      {
        id: "graph",
        name: "Graph",
        rows: [
          row({
            tier: "vault",
            phase: "layout-settle",
            kind: "point",
            n: 1,
            p95Ms: 5000,
          }),
        ],
      },
    ];
    const snapshot = buildSummarySnapshot(editorAndGraph, {
      generatedAt: "fixed",
    });
    expect(snapshot.bottlenecks.map((b) => b.surface)).toEqual([
      "editor-layout",
      "editor-typing",
      "editor-isolation",
    ]);
    expect(
      snapshot.bottlenecks.find((b) => b.surface === "graph"),
    ).toBeUndefined();
  });
});

describe("benchmarks-latest.json model", () => {
  it("serializes a stable, parseable snapshot payload", () => {
    const snapshot = buildSummarySnapshot(sections, {
      generatedAt: "2026-01-01T00:00:00.000Z",
    });
    const json = formatSummarySnapshot(snapshot);
    expect(json.endsWith("\n")).toBe(true);
    expect(JSON.parse(json)).toEqual(snapshot);
    expect(snapshot.version).toBe(1);
    expect(snapshot.generatedAt).toBe("2026-01-01T00:00:00.000Z");
  });
});
