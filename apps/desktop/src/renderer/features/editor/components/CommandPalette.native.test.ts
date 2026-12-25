// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";

import { useCommandPaletteStore } from "../store/commandPaletteStore";
import { mountCommandPalette } from "./CommandPalette.native";

describe("native CommandPalette", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    useCommandPaletteStore.setState({ open: false, initialStepId: null });
    document.body.innerHTML = "";
  });

  it("mounts the controller only while the store is open", async () => {
    const keybindingService = createKeybindingService({
      commands: createCommandService(),
    });
    const trigger = document.createElement("button");
    trigger.textContent = "focus target";
    document.body.appendChild(trigger);
    trigger.focus();

    const handle = mountCommandPalette({ keybindingService });
    expect(document.querySelector("[data-palette]")).toBeNull();

    useCommandPaletteStore.getState().openPalette();
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-controls="command-palette-results"]',
    );
    expect(input).not.toBeNull();
    expect(input?.getAttribute("aria-label")).toBe("Type a command");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(input);

    useCommandPaletteStore.getState().closePalette();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector("[data-palette]")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    handle.destroy();
  });
});
