// @vitest-environment jsdom
import "@workspace/ui/test/setup";
import { EventBus } from "@workspace/app-api";
import { createCommandService } from "@workspace/commands/pure";
import { describe, expect, it } from "vitest";
import { Workspace } from "../features/workspace";
import { bindWorkspaceRibbon } from "./bindWorkspaceRibbon";

describe("bindWorkspaceRibbon", () => {
  it("removes the redundant brand item while keeping Settings in the bottom group", () => {
    const workspace = new Workspace();
    const commands = createCommandService();
    const events = new EventBus();
    const dispose = bindWorkspaceRibbon(workspace, events, commands);
    try {
      const bottom = workspace.leftRibbon.bottomEl;
      expect(bottom.querySelector('[data-ribbon-item-id="brand"]')).toBeNull();
      const settings = bottom.querySelector<HTMLElement>(
        '[data-ribbon-item-id="settings"]',
      );
      expect(settings).not.toBeNull();
      expect(settings?.getAttribute("aria-label")).toBe("Settings");
      expect(bottom.children[0]).toBe(workspace.leftRibbon.updateSlotEl);
      expect(
        bottom.querySelector('[data-ribbon-item-id="update"]'),
      ).toBeNull();
    } finally {
      dispose();
      workspace.dispose();
      commands.dispose();
    }
  });
});
