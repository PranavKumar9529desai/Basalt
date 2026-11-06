import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@workspace/platform";
import { viewRegistry } from "@workspace/views";
import { routeEntry } from "./openEntry";
import type { FlatTreeNode } from "../../features/vault";

vi.mock("@workspace/platform", () => ({ invoke: vi.fn() }));
vi.mock("../../features/settings", () => ({
  getSetting: () => ({}),
}));

const noop = () => null;

function registerCoreViews() {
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
    vi.mocked(invoke).mockReset();
    registerCoreViews();
  });

  it("sends a binary .md to the OS, never to the markdown view", async () => {
    vi.mocked(invoke).mockResolvedValue({ document: null, content: "binary" });
    await expect(routeEntry("bin.md", [])).resolves.toEqual({ kind: "system" });
  });

  it("opens a prose .excalidraw.md as markdown (no drawing claim from name alone)", async () => {
    vi.mocked(invoke).mockResolvedValue({ document: "markdown", content: "text" });
    await expect(routeEntry("sketch.excalidraw.md", [])).resolves.toEqual({
      kind: "view",
      type: "markdown",
    });
  });

  it("routes an image to the asset view", async () => {
    vi.mocked(invoke).mockResolvedValue({ document: null, content: "binary" });
    await expect(routeEntry("photo.png", [])).resolves.toEqual({
      kind: "view",
      type: "asset",
    });
  });

  it("sends an unclaimed binary to the OS", async () => {
    vi.mocked(invoke).mockResolvedValue({ document: null, content: "binary" });
    await expect(routeEntry("archive.zip", [])).resolves.toEqual({ kind: "system" });
  });

  it("trusts an indexed leaf kind for a note path without an IPC call", async () => {
    const nodes = [
      { kind: "file", path: "board.kanban.md", leafKind: "kanban" },
    ] as unknown as FlatTreeNode[];
    vi.mocked(invoke).mockResolvedValue({ document: null, content: "binary" });
    await expect(routeEntry("board.kanban.md", nodes)).resolves.toEqual({
      kind: "view",
      type: "kanban",
    });
    expect(invoke).not.toHaveBeenCalled();
  });
});
