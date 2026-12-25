// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";

import { settingsRegistry } from "../lib/registry";
import { useSettingsModalStore } from "../store";
import { mountSettingsModal } from "./SettingsModal.native";

describe("native SettingsModal", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    settingsRegistry.resetForTest();
    useSettingsModalStore.setState({
      isOpen: false,
      activeSection: "general",
      searchQuery: "",
      zoomIndicator: { label: null, visible: false },
    });
    document.body.innerHTML = "";
  });

  it("mounts native nav/content and closes when the open dialog receives Escape", () => {
    settingsRegistry.register({
      id: "general",
      label: "General",
      group: "options",
      icon: "settings",
      order: 0,
    });
    const keymap = createKeybindingService({
      commands: createCommandService(),
    });
    const trigger = document.createElement("button");
    trigger.textContent = "focus target";
    document.body.appendChild(trigger);
    trigger.focus();

    const handle = mountSettingsModal({ keymap });
    expect(document.querySelector('[role="dialog"][aria-label="Settings"]')).toBeNull();

    useSettingsModalStore.getState().open();
    expect(
      document.querySelector('[role="dialog"][aria-label="Settings"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('input[placeholder="Search settings..."]'),
    ).not.toBeNull();
    expect(
      document.querySelector('button[aria-label="Close settings"]'),
    ).not.toBeNull();
    expect(document.body.textContent).toContain("General");

    const target =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : document;
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(useSettingsModalStore.getState().isOpen).toBe(false);
    expect(document.querySelector('[role="dialog"][aria-label="Settings"]')).toBeNull();
    handle.destroy();
  });
});
