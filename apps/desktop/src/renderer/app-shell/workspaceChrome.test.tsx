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
      ribbon: {
        items: { count: number; first: unknown; second: unknown };
      } | null;
      headers: Array<{ kind: string; group: string | null; slots: string[] }>;
      toggles: Array<{
        side: string | null;
        host: string;
        label: string | null;
      }>;
      toggleCount: number;
      tab: { box: unknown } | null;
      dockTab: { box: unknown } | null;
      title: { row: unknown; title: unknown } | null;
      header: { strip: unknown; row: unknown };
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

    // Real imperative DOM selectors: ribbon left toggle + top-right right-dock
    // toggle, tab header containers, active tab/title rows all resolve to non-null measurements.
    expect(report.ribbon).not.toBeNull();
    expect(report.ribbon!.items.count).toBeGreaterThanOrEqual(1);
    expect(report.ribbon!.items.first).not.toBeNull();
    expect(report.headers.map((h) => h.kind)).toEqual(
      expect.arrayContaining(["pane", "dock"]),
    );
    expect(report.headers.some((h) => h.slots.includes("tab"))).toBe(true);
    expect(report.tab).not.toBeNull();
    expect(report.tab!.box).not.toBeNull();
    expect(report.dockTab).not.toBeNull();
    expect(report.title).not.toBeNull();
    expect(report.title!.row).not.toBeNull();
    expect(report.header.strip).not.toBeNull();
    expect(report.toggles).toHaveLength(2);
    expect(report.toggleCount).toBe(2);
    expect(report.toggles.find((t) => t.side === "left")?.host).toBe("ribbon");
    expect(report.toggles.find((t) => t.side === "right")?.host).toBe("pane");
    expect(report.toggles.map((t) => t.side)).toEqual(
      expect.arrayContaining(["left", "right"]),
    );

    workspace.dispose();
    unmount();
  });
});
