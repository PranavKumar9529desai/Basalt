/**
 * `workspace_chrome` against the imperative workspace DOM: leaves report
 * across main, left and right, and sidedocks carry collapsed state —
 * the geometry contract the agent tool layer asserts on `agent:dev`.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Workspace } from "../features/workspace";
import { workspaceChrome } from "../shared/agent/tools/workspaceChrome";

function leaf(id: string, viewType: string, title: string) {
  return {
    id,
    type: "leaf" as const,
    state: { type: viewType, state: { title } },
  };
}

describe("workspace_chrome over the imperative workspace", () => {
  it("reports leaves in main, left dock and right dock", () => {
    const workspace = new Workspace();
    workspace.hydrate({
      version: 4,
      main: {
        id: "pane-main",
        type: "tabs",
        currentTab: 0,
        children: [leaf("main-1", "markdown", "Note")],
      },
      left: {
        id: "sidedock-left",
        type: "split",
        direction: "vertical",
        collapsed: false,
        width: 280,
        children: [
          {
            id: "pane-left",
            type: "tabs",
            currentTab: 0,
            children: [leaf("left-1", "file-explorer", "Files")],
          },
        ],
      },
      right: {
        id: "sidedock-right",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 320,
        children: [
          {
            id: "pane-right",
            type: "tabs",
            currentTab: 0,
            children: [leaf("right-1", "backlinks", "Backlinks")],
          },
        ],
      },
      active: "main-1",
    });
    const { container, unmount } = render(
      <div data-basalt-workspace-frame="" />,
    );
    workspace.attachTo(container.firstElementChild as HTMLElement);

    const report = workspaceChrome() as {
      sidedocks: Array<{ side: string | null; collapsed: boolean }>;
      leaves: Array<{ leafId: string | null; side: string }>;
      docks: Array<{ side: string | null }>;
    };

    expect(report.sidedocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ side: "left", collapsed: false }),
        expect.objectContaining({ side: "right", collapsed: true }),
      ]),
    );
    expect(report.leaves).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ leafId: "main-1", side: "main" }),
        expect.objectContaining({ leafId: "left-1", side: "left" }),
        expect.objectContaining({ leafId: "right-1", side: "right" }),
      ]),
    );
    expect(report.docks.map((dock) => dock.side)).toEqual(
      expect.arrayContaining(["left", "right"]),
    );

    workspace.dispose();
    unmount();
  });
});
