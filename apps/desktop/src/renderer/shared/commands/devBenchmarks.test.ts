import { commandService } from "@workspace/commands/pure";
import { declareForTest } from "./testUtils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BenchmarkEntry } from "@workspace/benchmarks";
const { hostCall, mockQueries } = vi.hoisted(() => {
  const hostCall = vi.fn<
    (endpoint: string, args?: unknown) => Promise<unknown>
  >(async () => []);
  return {
    hostCall,
    mockQueries: () =>
      new Proxy(
        {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
        {
          get(_target, endpoint: string) {
            return (...args: unknown[]) =>
              hostCall(endpoint, ...args).then((value) => ({
                ok: true,
                value,
              }));
          },
        },
      ),
  };
});

const {
  writeReportMock,
  flushTraceMock,
  disposePaneMock,
  getBenchmarksMock,
  benchSessionMock,
} = vi.hoisted(() => ({
  writeReportMock: vi.fn(),
  flushTraceMock: vi.fn(),
  disposePaneMock: vi.fn(),
  getBenchmarksMock: vi.fn(),
  benchSessionMock: vi.fn(),
}));

vi.mock("@workspace/benchmarks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/benchmarks")>()),
  getBenchmarks: getBenchmarksMock,
}));
vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    // The bench host resolves its session command through the shared
    // endpoint tables.
    createEndpointTables: () => ({
      hostCommands: { host_bench_session: benchSessionMock },
      queries: mockQueries(),
    }),
  };
});
vi.mock("../benchmarks/services", () => ({
  benchServices: {
    openFixtureTab: vi.fn(),
    openViewTab: vi.fn(),
    openStored: vi.fn(),
    closeTab: vi.fn(),
    writeFixtureFile: vi.fn(),
    deleteFixtureTab: vi.fn(),
    writeReport: writeReportMock,
  },
  disposeBenchPane: disposePaneMock,
  ensureBenchTraceConfigured: vi.fn(),
  flushSurfaceTrace: flushTraceMock,
  writeReport: writeReportMock,
}));
vi.mock("../benchmarks/editorBench", () => ({
  EDITOR_BENCH_REPORTS: new Set([
    "editor-typing",
    "editor-layout",
    "editor-isolation",
  ]),
  runAndWriteTypingReport: vi.fn(),
  runAndWriteLayoutReport: vi.fn(),
  runAndWriteIsolationReport: vi.fn(),
}));
vi.mock("../actions/activeEditor", () => ({
  resolveActiveController: () => null,
}));

function declarativeEntry(): BenchmarkEntry {
  return {
    id: "alpha",
    name: "Alpha",
    load: async () => ({
      mount: async () => ({}),
      unmount: () => {},
      tiers: [{ id: "t1", build: () => ({}) }],
      phases: [
        { kind: "mount", id: "open-cold", note: "cold open" },
        { id: "tap", run: () => {}, note: "tap" },
      ],
    }),
  };
}

function throwingEntry(id = "boom"): BenchmarkEntry {
  return {
    id,
    name: "Boom",
    load: async () => ({
      run: async () => {
        throw new Error("direct exploded");
      },
    }),
  };
}

function reports(): Map<string, string> {
  return new Map(
    writeReportMock.mock.calls.map(([file, md]) => [String(file), String(md)]),
  );
}

getBenchmarksMock.mockReturnValue([declarativeEntry(), throwingEntry()]);
const { runBenchSuite, devBenchmarkCommandDeclarations } = await import(
  "./devBenchmarks"
);

describe("runBenchSuite", () => {
  beforeEach(() => {
    hostCall.mockReset();
    hostCall.mockResolvedValue(undefined);
    benchSessionMock.mockReset();
    benchSessionMock.mockResolvedValue({ ok: true, value: undefined });
    writeReportMock.mockReset();
    writeReportMock.mockResolvedValue("/tmp/report.md");
    flushTraceMock.mockReset();
    flushTraceMock.mockResolvedValue(undefined);
    disposePaneMock.mockReset();
    getBenchmarksMock.mockReturnValue([declarativeEntry(), throwingEntry()]);
    declareForTest(devBenchmarkCommandDeclarations());
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
  });

  it("runs a single surface through the host session and writes its report", async () => {
    const outcome = await runBenchSuite([declarativeEntry()], {
      writeSummary: false,
    });

    const actions = benchSessionMock.mock.calls.map((call) => call[0]?.action);
    expect(actions).toContain("start");
    expect(actions).toContain("trim");
    expect(actions.at(-1)).toBe("end");
    expect(flushTraceMock).toHaveBeenCalledWith("alpha");
    expect(disposePaneMock).toHaveBeenCalledTimes(1);

    const byFile = reports();
    expect(byFile.get("bench-alpha.md")).toContain("| open-cold |");
    expect(byFile.has("benchmarks-summary.md")).toBe(false);
    expect(outcome.failed).toBe(false);
  });

  it("persists a throwing DirectSpec into its report and the combined summary", async () => {
    const outcome = await runBenchSuite([declarativeEntry(), throwingEntry()], {
      writeSummary: true,
    });

    const byFile = reports();
    expect(byFile.get("bench-boom.md")).toContain("direct exploded");
    expect(byFile.get("bench-boom.md")).toContain("ERROR");
    expect(byFile.get("benchmarks-summary.md")).toContain("direct exploded");
    expect(byFile.get("benchmarks-latest.json")).toContain('"version": 1');
    expect(flushTraceMock).toHaveBeenCalledWith("alpha");
    expect(flushTraceMock).toHaveBeenCalledWith("boom");
    expect(disposePaneMock).toHaveBeenCalledTimes(1);
    expect(outcome.failed).toBe(true);
  });

  it("registers the unified surface and all-run commands", () => {
    expect(commandService.isAvailable("dev:bench:all")).toBe(true);
    expect(commandService.isAvailable("dev:bench:alpha")).toBe(true);
    expect(commandService.isAvailable("dev:bench:boom")).toBe(true);
  });

  it("supports window.runBench('all') and throws on unknown surface ids", async () => {
    const runBench = (window as unknown as { runBench?: (id: string) => void }).runBench;
    expect(typeof runBench).toBe("function");
    expect(() => runBench?.("missing-surface")).toThrow("Unknown benchmark surface: missing-surface");

    runBench?.("all");
    await vi.waitFor(() => {
      expect(reports().has("benchmarks-summary.md")).toBe(true);
    });
  });
});
