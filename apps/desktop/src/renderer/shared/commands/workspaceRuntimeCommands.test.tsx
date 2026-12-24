import { commandService } from "@workspace/commands/pure";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "../../features/workspace";
import {
  clearAppRuntime,
  setAppRuntime,
  type AppRuntimeLike,
} from "../actions/appRuntimeRef";
import { declareForTest } from "./testUtils";
import { dockCommandDeclarations } from "./dockCommands";
import { workspaceCommandDeclarations } from "./workspaceCommands";

const { mockQueries } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async () => []);
    return new Proxy(
      {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
      {
        get(_target, endpoint: string) {
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value) => ({ ok: true, value }));
        },
      },
    );
  },
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

describe("workspace commands over the imperative runtime", () => {
  let workspace: Workspace;
  let host: HTMLDivElement | null = null;

  beforeEach(() => {
    declareForTest(workspaceCommandDeclarations());
    declareForTest(dockCommandDeclarations());
    host = document.createElement("div");
    document.body.append(host);
    workspace = new Workspace();
    workspace.attachTo(host);
    workspace.hydrate({
      version: 4,
      main: {
        id: "pane-main",
        type: "tabs",
        currentTab: 1,
        children: [
          {
            id: "n1",
            type: "leaf",
            pinned: true,
            state: {
              type: "markdown",
              state: { path: "a.md", title: "A" },
            },
          },
          {
            id: "n2",
            type: "leaf",
            state: {
              type: "markdown",
              state: { path: "b.md", title: "B" },
            },
          },
        ],
      },
      left: {
        id: "sidedock-left",
        type: "split",
        direction: "vertical",
        collapsed: false,
        width: 300,
        children: [],
      },
      right: {
        id: "sidedock-right",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 300,
        children: [],
      },
      active: "n2",
    });
    setAppRuntime({
      app: undefined as never,
      workspace,
      vaultPath: "/vault",
      flush: async () => "clean",
      dispose: () => {},
    } satisfies AppRuntimeLike);
  });

  afterEach(() => {
    clearAppRuntime();
    workspace.dispose();
    host?.remove();
    host = null;
  });

  it("cycles tabs within the active pane", () => {
    expect(commandService.execute("tabs:previous")).toBe(true);
    expect(workspace.activeLeaf?.id).toBe("n1");
    expect(commandService.execute("tabs:next")).toBe(true);
    expect(workspace.activeLeaf?.id).toBe("n2");
    expect(document.activeElement).toBe(workspace.activeLeaf?.tabHeaderEl);
  });

  it("unpins a pinned leaf before closing it on Mod+W", () => {
    workspace.setActiveLeaf(workspace.getLeafById("n1"), { focus: false });
    expect(commandService.execute("tabs:close-active")).toBe(true);
    expect(workspace.getLeafById("n1")?.pinned).toBe(false);

    expect(commandService.execute("tabs:close-active")).toBe(true);
    expect(workspace.getLeafById("n1")).toBeNull();
  });

  it("pane:split-right opens an empty leaf in a new pane", () => {
    const before = workspace.getAllLeaves().length;
    expect(commandService.execute("pane:split-right")).toBe(true);
    expect(workspace.getAllLeaves()).toHaveLength(before + 1);
    expect(workspace.activeLeaf?.viewType).toBe("empty");
    expect(workspace.activeLeaf?.isInSidedock()).toBe(false);
  });

  it("dock toggles and dock-open commands operate on the sidedocks", () => {
    // An empty sidedock auto-collapses during hydration normalization.
    expect(workspace.leftSplit.collapsed).toBe(true);
    expect(commandService.execute("dock:toggle-left")).toBe(true);
    expect(workspace.leftSplit.collapsed).toBe(false);

    expect(commandService.execute("dock:open-tags")).toBe(true);
    const tags = workspace
      .getAllLeaves()
      .find((leaf) => leaf.viewType === "tags");
    expect(tags?.isInSidedock()).toBe(true);
    expect(workspace.rightSplit.collapsed).toBe(false);
    expect(workspace.activeLeaf?.id).toBe(tags?.id);
  });

  it("tabs:toggle-pin flips the active leaf pin", () => {
    expect(commandService.execute("tabs:toggle-pin")).toBe(true);
    expect(workspace.getLeafById("n2")?.pinned).toBe(true);
  });
});
