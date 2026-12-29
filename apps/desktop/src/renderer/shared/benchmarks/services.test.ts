import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAppRuntime } from "../actions/appRuntimeRef";
import {
  getTestWorkspace,
  openTabForTest,
  resetTestWorkspace,
} from "../commands/testUtils";
import { leafPath, tabsOfLeaf } from "../actions/workspaceLeaves";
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

const files = new Map<string, string>();
const { discardPathMock, processMetricsMock } = vi.hoisted(() => ({
  discardPathMock: vi.fn(),
  processMetricsMock: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    setIpcTimingListener: vi.fn(),
    // Bench services reach every host command through the shared endpoint
    // tables; build them from the stub transport so the calls stay visible.
    createEndpointTables: () => ({
      queries: mockQueries(),
      bytes: {
        save_canvas: (
          args: { path: string },
          bytes: Uint8Array,
        ) =>
          hostCall("save_canvas", {
            path: args.path,
            content: new TextDecoder().decode(bytes),
          }).then((value) => ({ ok: true, value })),
      },
      hostCommands: {
        get_process_metrics: processMetricsMock,
        host_trash_paths: (args: { paths: string[] }) =>
          hostCall("host_trash_paths", args).then((value) => ({
            ok: true,
            value,
          })),
      },
    }),
  };
});

vi.mock("../actions/openEntry", () => ({
  routeEntry: async () => ({ kind: "view", type: "markdown" }),
}));

const order: string[] = [];

/** Fresh workspace plus the hub's document authority the bench uses. */
function resetBenchWorkspace(): void {
  resetTestWorkspace();
  (
    getAppRuntime()!.app as { documentAuthority: { discardPath: unknown } }
  ).documentAuthority = { discardPath: discardPathMock };
}

beforeEach(() => {
  files.clear();
  order.length = 0;
  discardPathMock.mockReset();
  processMetricsMock.mockReset();
  processMetricsMock.mockResolvedValue({ ok: true, value: [] });
  discardPathMock.mockImplementation(() => {
    order.push("discard");
    return 1;
  });
  hostCall.mockReset();
  hostCall.mockImplementation(async (cmd: string, args?: unknown) => {
    const payload = (args ?? {}) as Record<string, unknown>;
    if (cmd === "host_trash_paths") {
      order.push("delete");
      for (const p of (payload.paths as string[]) ?? []) files.delete(p);
      return { success: true };
    }
    if (cmd === "create_untitled_canvas") {
      const path = "Untitled.canvas";
      files.set(path, "");
      return { path, name: path };
    }
    if (cmd === "save_canvas") {
      files.set(String(payload.path), String(payload.content));
      return null;
    }
    if (cmd === "save_base") {
      const path = String(payload.path);
      files.set(path, String(payload.content));
      return { path, saved: true };
    }
    if (cmd === "create_folder") {
      const path = String(payload.name);
      files.set(path, "__dir__");
      return { path, name: path };
    }
    if (cmd === "create_note") {
      const raw = String(payload.name);
      const path = raw.endsWith(".md") ? raw : `${raw}.md`;
      files.set(path, "");
      return { path, name: path };
    }
    if (cmd === "save_note") {
      files.set(String(payload.path), String(payload.content));
      return null;
    }
    return null;
  });
});

describe("benchServices.writeFixtureFile", () => {
  it("writes .canvas fixtures with a .canvas path and persists JSON payload", async () => {
    const { benchServices } = await import("./services");
    const payload = '{"nodes":[{"id":"n0"}],"edges":[]}';
    const path = await benchServices.writeFixtureFile(
      "bench-canvas-50.canvas",
      payload,
    );

    expect(path.endsWith(".canvas")).toBe(true);
    expect(path.endsWith(".canvas.md")).toBe(false);
    expect(files.get(path)).toBe(payload);
  });

  it("writes .base fixtures via save_base and creates folder fixtures without appending .md", async () => {
    const { benchServices } = await import("./services");
    const baseYaml = "views:\n  - type: table\n    name: Table\n";
    const basePath = await benchServices.writeFixtureFile(
      "bench-bases-50.base",
      baseYaml,
    );
    expect(basePath).toBe("bench-bases-50.base");
    expect(files.get(basePath)).toBe(baseYaml);

    const folderPath = await benchServices.writeFixtureFile(
      "bench-folder-50/",
      "",
    );
    expect(folderPath).toBe("bench-folder-50");
    expect(files.get(folderPath)).toBe("__dir__");
  });
});

describe("benchServices.writeReport", () => {
  it("sends the generated write_dev_report contract payload", async () => {
    const { writeReport } = await import("./services");
    hostCall.mockResolvedValue("/tmp/basalt-reports/bench-x.md");

    const path = await writeReport("bench-x.md", "# report");

    expect(path).toBe("/tmp/basalt-reports/bench-x.md");
    expect(hostCall).toHaveBeenCalledWith("write_dev_report", {
      file_name: "bench-x.md",
      contents: "# report",
    });
  });
});

describe("bench pane isolation", () => {
  it("opens fixtures beside an empty anchor, never cloning or reopening a user tab", async () => {
    const { benchServices, disposeBenchPane } = await import("./services");
    resetBenchWorkspace();
    const userTab = openTabForTest({
      path: "projects/Real.md",
      title: "Real",
      viewType: "markdown",
    });
    const userLeaf = getTestWorkspace().getLeafById(userTab)!;
    const userBefore = {
      id: userLeaf.id,
      path: leafPath(userLeaf),
      viewType: userLeaf.viewType,
    };

    try {
      const path = await benchServices.openFixtureTab(
        "bench-scratch.md",
        "# Editor Benchmark\n",
      );
      const workspace = getTestWorkspace();
      const fixture = workspace
        .getAllLeaves()
        .find((leaf) => leafPath(leaf) === path);
      expect(fixture).toBeDefined();
      expect(fixture?.id).not.toBe(userTab);
      expect(
        workspace
          .getAllLeaves()
          .filter((leaf) => leafPath(leaf) === "projects/Real.md"),
      ).toHaveLength(1);
      expect(
        workspace.getAllLeaves().some((leaf) => leaf.viewType === "empty"),
      ).toBe(true);

      const fixtureId = fixture?.id;
      if (fixtureId) await benchServices.closeTab(fixtureId);
      const after = workspace.getLeafById(userTab);
      expect(
        after && {
          id: after.id,
          path: leafPath(after),
          viewType: after.viewType,
        },
      ).toEqual(userBefore);
      expect(
        workspace
          .getAllLeaves()
          .filter((leaf) => leafPath(leaf) === "projects/Real.md"),
      ).toHaveLength(1);
    } finally {
      disposeBenchPane();
    }
  });

  it("recovers when the restored active pane id is stale", async () => {
    const { benchServices, disposeBenchPane } = await import("./services");
    resetBenchWorkspace();
    // No active leaf (stale restored focus): the bench pane anchors on
    // the first real leaf instead of failing the whole suite.
    getTestWorkspace().setActiveLeaf(null);

    try {
      const path = await benchServices.openFixtureTab(
        "bench-stale-pane.md",
        "# Stale pane\n",
      );
      expect(path).toContain("bench-stale-pane");
      expect(
        new Set(
          getTestWorkspace()
            .getAllLeaves()
            .map((leaf) => tabsOfLeaf(leaf)?.id),
        ).size,
      ).toBe(2);
    } finally {
      disposeBenchPane();
    }
  });

  it("discards working copies when closing a stored benchmark tab", async () => {
    const { benchServices, disposeBenchPane } = await import("./services");
    resetBenchWorkspace();

    try {
      const tabId = await benchServices.openStored(
        "bench-drawing-50.excalidraw.md",
        {
          viewType: "drawing",
        },
      );
      discardPathMock.mockClear();
      await benchServices.closeTab(tabId);
      expect(discardPathMock).toHaveBeenCalledWith(
        "bench-drawing-50.excalidraw.md",
      );
    } finally {
      disposeBenchPane();
    }
  });

  it("discards dirty fixture working copies before closing the tab or deleting the file", async () => {
    const { benchServices, disposeBenchPane } = await import("./services");
    resetBenchWorkspace();

    try {
      const path = await benchServices.openFixtureTab(
        "bench-dirty.md",
        "# dirty\n",
      );
      order.length = 0;
      await benchServices.deleteFixtureTab(path);
      expect(order).toEqual(["discard", "delete"]);
      expect(discardPathMock).toHaveBeenCalledWith(path);
      expect(files.has(path)).toBe(false);
    } finally {
      disposeBenchPane();
    }
  });
});
