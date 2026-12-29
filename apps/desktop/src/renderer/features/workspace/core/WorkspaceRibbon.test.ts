import { describe, expect, it, vi } from "vitest";
import {
  createIconSvg,
  resolveIconName,
  resolveIconTarget,
} from "@workspace/ui/components/icons";
import { WorkspaceRibbon } from "./WorkspaceRibbon";

describe("WorkspaceRibbon", () => {
  it("registers app-update as a 24x24 outline glyph", () => {
    const target = resolveIconTarget("app-update");
    expect(resolveIconName("app-update")).toBe("app-update");
    expect(target?.frame).toEqual({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
    });
    expect(target?.parts.length).toBeGreaterThan(0);
  });

  it("keeps the dedicated update slot in the bottom group above Settings across re-renders", () => {
    const ribbon = new WorkspaceRibbon();
    const click = vi.fn();
    const slot = ribbon.updateSlotEl;
    document.body.append(ribbon.containerEl);
    try {
      expect(slot.parentElement).toBe(ribbon.bottomEl);

      ribbon.registerItem({
        id: "settings",
        icon: "settings",
        label: "Settings",
        section: "settings",
        onClick: click,
      });

      const settingsButton = ribbon.bottomEl.querySelector<HTMLElement>(
        '[data-ribbon-item-id="settings"]',
      );
      expect(settingsButton).not.toBeNull();
      expect(
        ribbon.updateSlotEl.compareDocumentPosition(settingsButton!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      ribbon.setBottomItems([
        {
          id: "extra-bottom",
          icon: "search",
          label: "Extra bottom",
          onClick: click,
        },
      ]);

      expect(ribbon.updateSlotEl).toBe(slot);
      expect(slot.parentElement).toBe(ribbon.bottomEl);
      expect(slot.isConnected).toBe(true);
      expect(ribbon.bottomEl.children[0]).toBe(slot);

      ribbon.registerItem({
        id: "settings",
        icon: "settings",
        label: "Settings",
        section: "settings",
        onClick: click,
      });
      expect(ribbon.updateSlotEl).toBe(slot);
      expect(slot.parentElement).toBe(ribbon.bottomEl);
      expect(ribbon.bottomEl.children[0]).toBe(slot);
      expect(
        ribbon.bottomEl.querySelector('[data-ribbon-item-id="settings"]'),
      ).not.toBeNull();
      expect(
        ribbon.bottomEl.querySelector('[data-ribbon-item-id="extra-bottom"]'),
      ).not.toBeNull();
    } finally {
      ribbon.containerEl.remove();
      ribbon.dispose();
    }
  });

  it("renders the app-update glyph for ribbon items", () => {
    const ribbon = new WorkspaceRibbon();
    try {
      ribbon.registerItem({
        id: "update",
        icon: "app-update",
        label: "Update",
        section: "settings",
        onClick: vi.fn(),
      });
      const button = ribbon.bottomEl.querySelector<HTMLElement>(
        '[data-ribbon-item-id="update"]',
      );
      const icon = button?.querySelector("svg");
      expect(icon).not.toBeNull();
      expect(icon?.outerHTML).toBe(
        createIconSvg("app-update", { size: 16, stroke: 2 })?.outerHTML,
      );
    } finally {
      ribbon.dispose();
    }
  });
});
