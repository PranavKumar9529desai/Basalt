import { beforeEach, describe, expect, it, vi } from "vitest";

import { ViewRegistry } from "../app/ViewRegistry";
import { setAppRuntime } from "./appRuntimeRef";
import { routeEntry } from "./openEntry";
import type { FlatTreeNode } from "../../features/vault";

const viewRegistry = new ViewRegistry();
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

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});
vi.mock("../../features/settings", () => ({
  getSetting: () => ({}),
}));

const noop = () => null;

function registerCoreViews() {
  setAppRuntime({
    app: { views: viewRegistry } as never,
    workspace: undefined as never,
    vaultPath: "/vault",
    flush: async () => "clean",
    dispose: () => {},
  });
  viewRegistry.register({
    type: "markdown",
    name: "Markdown",
    extensions: [".md"],
    dataMode: "text",
    priority: "builtin",
    component: noop,
  });
  viewRegistry.register({
    type: "asset",
    name: "Asset",
    extensions: [".png", ".jpg"],
    dataMode: "binary",
    priority: "builtin",
    component: noop,
  });
  viewRegistry.register({
    type: "kanban",
    name: "Kanban",
    extensions: [".kanban.md"],
    dataMode: "text",
    priority: "builtin",
    component: noop,
  });
}

describe("routeEntry", () => {
  beforeEach(() => {
    vi.mocked(hostCall).mockReset();
    registerCoreViews();
  });

  it("sends a binary .md to the OS, never to the markdown view", async () => {
    vi.mocked(hostCall).mockResolvedValue({
      document: null,
      content: "binary",
    });
    await expect(routeEntry("bin.md", [])).resolves.toEqual({ kind: "system" });
  });

  it("opens a prose .excalidraw.md as markdown (no drawing claim from name alone)", async () => {
    vi.mocked(hostCall).mockResolvedValue({
      document: "markdown",
      content: "text",
    });
    await expect(routeEntry("sketch.excalidraw.md", [])).resolves.toEqual({
      kind: "view",
      type: "markdown",
    });
  });

  it("routes an image to the asset view", async () => {
    vi.mocked(hostCall).mockResolvedValue({
      document: null,
      content: "binary",
    });
    await expect(routeEntry("photo.png", [])).resolves.toEqual({
      kind: "view",
      type: "asset",
    });
  });

  it("sends an unclaimed binary to the OS", async () => {
    vi.mocked(hostCall).mockResolvedValue({
      document: null,
      content: "binary",
    });
    await expect(routeEntry("archive.zip", [])).resolves.toEqual({
      kind: "system",
    });
  });

  it("trusts an indexed leaf kind for a note path without an IPC call", async () => {
    const nodes = [
      { kind: "file", path: "board.kanban.md", leafKind: "kanban" },
    ] as unknown as FlatTreeNode[];
    vi.mocked(hostCall).mockResolvedValue({
      document: null,
      content: "binary",
    });
    await expect(routeEntry("board.kanban.md", nodes)).resolves.toEqual({
      kind: "view",
      type: "kanban",
    });
    expect(hostCall).not.toHaveBeenCalled();
  });

  it("routes folder:// URIs and folder tree nodes to the folder view without IPC", async () => {
    await expect(routeEntry("folder://projects/sub", [])).resolves.toEqual({
      kind: "view",
      type: "folder",
    });
    const nodes = [
      { kind: "folder", path: "projects/sub" },
    ] as unknown as FlatTreeNode[];
    await expect(routeEntry("projects/sub", nodes)).resolves.toEqual({
      kind: "view",
      type: "folder",
    });
    expect(hostCall).not.toHaveBeenCalled();
  });
});
