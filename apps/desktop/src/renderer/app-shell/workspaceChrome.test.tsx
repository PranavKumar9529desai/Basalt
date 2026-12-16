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
      workspaceClasses: string[];
      frameless: {
        leftOpen: boolean;
        primaryOpen: boolean;
        rightOpen: boolean;
        secondaryOpen: boolean;
      };
      sidedocks: Array<{ side: string | null; collapsed: boolean }>;
      leaves: Array<{ leafId: string | null; side: string }>;
      docks: Array<{ side: string | null }>;
      ribbon: {
        classes: string[];
        items: { count: number; first: unknown; second: unknown };
      } | null;
      headers: Array<{
        kind: string;
        group: string | null;
        slots: string[];
        modTop: boolean;
        modTopLeftSpace: boolean;
        modTopRightSpace: boolean;
      }>;
      toggles: Array<{
        side: string | null;
        host: string;
        label: string | null;
        dockToggle: boolean;
        control: string | null;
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
    expect(report.toggles.every((t) => t.dockToggle)).toBe(true);
    expect(report.toggles.map((t) => t.control)).toEqual(
      expect.arrayContaining(["dock-left", "dock-right"]),
    );

    // Obsidian frameless contract: `.workspace` sidedock-open flags, ribbon
    // classes, and top-row tab flags from `updateFrameless()`.
    expect(report.workspaceClasses).toContain("workspace");
    expect(report.frameless).toEqual({
      leftOpen: true,
      primaryOpen: true,
      rightOpen: false,
      secondaryOpen: false,
    });
    expect(report.ribbon!.classes).toEqual(
      expect.arrayContaining(["side-dock-ribbon", "mod-primary", "mod-left"]),
    );
    const headerByGroup = new Map(report.headers.map((h) => [h.group, h]));
    expect(headerByGroup.get("pane-left")).toMatchObject({
      modTop: true,
      modTopLeftSpace: true,
      modTopRightSpace: false,
    });
    expect(headerByGroup.get("pane-main")).toMatchObject({
      modTop: true,
      modTopLeftSpace: false,
      modTopRightSpace: true,
    });
    expect(headerByGroup.get("pane-right")).toMatchObject({
      modTop: false,
      modTopLeftSpace: false,
      modTopRightSpace: false,
    });

    // VaultProfile slot lives inside the left sidedock (WorkspaceHost portals
    // `<VaultProfile />` into it; no external bottom bar).
    expect(workspace.leftSplit.vaultProfileEl?.classList.contains(
      "workspace-sidedock-vault-profile",
    )).toBe(true);
    expect(
      workspace.leftSplit.containerEl.contains(workspace.leftSplit.vaultProfileEl),
    ).toBe(true);

    // macOS: the right sidebar toggle reparents into the open right dock's
    // top tabs, and back to the top-right root pane when the dock closes.
    const frameEl = container.firstElementChild as HTMLElement;
    const rightToggle = frameEl.querySelector(
      '[data-workspace-control="dock-right"]',
    );
    expect(rightToggle).not.toBeNull();
    document.documentElement.setAttribute("data-platform", "macos");
    try {
      workspace.rightSplit.expand();
      workspace.updateFrameless();
      expect(rightToggle!.closest(".mod-sidedock")).not.toBeNull();
      workspace.rightSplit.collapse();
      workspace.updateFrameless();
      expect(rightToggle!.closest(".workspace-split.mod-root")).not.toBeNull();
    } finally {
      document.documentElement.removeAttribute("data-platform");
      workspace.updateFrameless();
    }

    workspace.dispose();
    unmount();
  });
});
