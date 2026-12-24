import {
  declareForTest,
  getTestWorkspace,
  openActiveNote,
  openTabForTest,
  resetTestWorkspace,
} from "./testUtils";
import { commandService } from "@workspace/commands/pure";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { leafToTabModel, type LeafTabModel } from "../actions/workspaceLeaves";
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

function activeTab(): LeafTabModel | undefined {
  const active = getTestWorkspace().activeLeaf;
  return active ? leafToTabModel(active) : undefined;
}

describe("local graph command", () => {
  beforeEach(() => {
    resetTestWorkspace();
    declareForTest(workspaceCommandDeclarations());
  });

  it("graph:open-local opens a graph leaf scoped to the active note", () => {
    openActiveNote("notes/Alpha.md");

    expect(commandService.execute("graph:open-local")).toBe(true);

    const tab = activeTab();
    expect(tab?.viewType).toBe("graph");
    expect(tab?.viewState).toEqual({
      type: "graph",
      local: true,
      localRoot: "notes/Alpha.md",
    });
  });

  it("graph:open-local is unavailable without an active note", () => {
    // The default test workspace holds a markdown leaf; repoint it at a
    // non-note path so no active note exists.
    openActiveNote("view://graph");
    const workspace = getTestWorkspace();
    for (const leaf of workspace.getAllLeaves()) workspace.closeLeaf(leaf);
    workspace.getLeaf({
      viewType: "empty",
      state: { path: "view://empty" },
      newTab: true,
    });

    expect(commandService.isAvailable("graph:open-local")).toBe(false);
    expect(commandService.execute("graph:open-local")).toBe(false);
    expect(
      getTestWorkspace()
        .getAllLeaves()
        .some((leaf) => leaf.viewType === "graph"),
    ).toBe(false);
  });

  it("graph:open-local is unavailable when the active tab is not a note", () => {
    openTabForTest({ path: "view://graph", title: "Graph", viewType: "graph" });

    expect(commandService.isAvailable("graph:open-local")).toBe(false);
    expect(activeTab()?.viewState).toBeUndefined();
  });
});
