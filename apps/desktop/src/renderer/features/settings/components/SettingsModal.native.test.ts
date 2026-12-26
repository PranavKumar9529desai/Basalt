// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";

import { createSettingsRegistry, type SettingsRegistry } from "../lib/registry";
import {
  createSettingsDataStore,
  type SettingsDataStore,
} from "../lib/settings-data";
import {
  createSettingsModalStore,
  type SettingsModalController,
} from "../store";
import { mountSettingsModal } from "./SettingsModal.native";

let settingsRegistry: SettingsRegistry;
let settingsModalStore: SettingsModalController;
let settingsData: SettingsDataStore;

describe("native SettingsModal", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  beforeEach(() => {
    settingsRegistry = createSettingsRegistry();
    settingsModalStore = createSettingsModalStore();
    settingsData = createSettingsDataStore();
  });

  afterEach(() => {
    settingsRegistry.dispose();
    settingsModalStore.dispose();
    settingsData.dispose();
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

    const handle = mountSettingsModal({ keymap, store: settingsModalStore, settingsData, registry: settingsRegistry });
    expect(document.querySelector('[role="dialog"][aria-label="Settings"]')).toBeNull();

    settingsModalStore.getState().open();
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
    expect(settingsModalStore.getState().isOpen).toBe(false);
    expect(document.querySelector('[role="dialog"][aria-label="Settings"]')).toBeNull();
    handle.destroy();
  });
});
