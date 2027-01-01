// @vitest-environment jsdom
import "@workspace/ui/test/setup";
import { EventBus } from "@workspace/app-api";
import { createCommandService } from "@workspace/commands/pure";
import { describe, expect, it, vi } from "vitest";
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

  it("mounts tooltips for ribbon actions and dock toggles and cleans them up on dispose", () => {
    vi.useFakeTimers();
    const workspace = new Workspace();
    const commands = createCommandService();
    const events = new EventBus();
    document.body.append(workspace.containerEl);
    const dispose = bindWorkspaceRibbon(workspace, events, commands);
    try {
      const newNote = workspace.leftRibbon.topEl.querySelector<HTMLButtonElement>(
        '[data-ribbon-item-id="new-note"]',
      );
      expect(newNote).not.toBeNull();
      newNote!.dispatchEvent(
        new PointerEvent("pointerenter", { pointerType: "mouse" }),
      );
      vi.advanceTimersByTime(399);
      expect(document.querySelector('[role="tooltip"]:not([hidden])')).toBeNull();

      vi.advanceTimersByTime(1);
      const tip = document.querySelector<HTMLElement>(
        '[role="tooltip"]:not([hidden])',
      );
      expect(tip?.textContent).toBe("New note");
      expect(tip?.getAttribute("data-side")).toBe("right");

      workspace.leftRibbon.leftDockToggleEl.dispatchEvent(
        new PointerEvent("pointerenter", { pointerType: "mouse" }),
      );
      vi.advanceTimersByTime(400);
      const tips = Array.from(
        document.querySelectorAll<HTMLElement>('[role="tooltip"]:not([hidden])'),
      );
      expect(tips.some((el) => el.textContent === "Toggle left dock" && el.getAttribute("data-side") === "right")).toBe(true);
    } finally {
      dispose();
      workspace.containerEl.remove();
      workspace.dispose();
      commands.dispose();
      vi.useRealTimers();
    }
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });

  it("mounts bottom-placed tooltip on right dock toggle", () => {
    vi.useFakeTimers();
    const workspace = new Workspace();
    const commands = createCommandService();
    const events = new EventBus();
    document.body.append(workspace.containerEl);
    const dispose = bindWorkspaceRibbon(workspace, events, commands);
    try {
      workspace.rightDockToggleEl.dispatchEvent(
        new PointerEvent("pointerenter", { pointerType: "mouse" }),
      );
      vi.advanceTimersByTime(400);
      const tip = document.querySelector<HTMLElement>(
        '[role="tooltip"]:not([hidden])',
      );
      expect(tip?.textContent).toBe("Toggle right dock");
      expect(tip?.getAttribute("data-side")).toBe("bottom");
    } finally {
      dispose();
      workspace.containerEl.remove();
      workspace.dispose();
      commands.dispose();
      vi.useRealTimers();
    }
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
  });
});
