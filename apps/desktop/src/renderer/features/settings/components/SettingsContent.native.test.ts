// @vitest-environment jsdom
import { signal } from "@workspace/utils/pure";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSettingsRegistry, type SettingsRegistry } from "../lib/registry";
import {
  createSettingsDataStore,
  type SettingsDataStore,
} from "../lib/settings-data";
import {
  createSettingsViewController,
  type SettingsViewController,
} from "../lib/settingsViewState";
import { mountSettingsContent } from "./SettingsContent.native";

let settingsRegistry: SettingsRegistry;
let controller: SettingsViewController;
let settingsData: SettingsDataStore;

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
});

beforeEach(() => {
  settingsRegistry = createSettingsRegistry();
  settingsData = createSettingsDataStore();
  controller = createSettingsViewController({
    registry: settingsRegistry,
    settingsData,
  });
});

afterEach(() => {
  controller.dispose();
  settingsRegistry.dispose();
  settingsData.dispose();
  document.body.innerHTML = "";
});

describe("native Settings content", () => {
  it("renders headers and declarative specs, filters them by query, and swaps native sections", () => {
    settingsRegistry.register({
      id: "general",
      label: "General",
      group: "options",
      icon: "settings",
      order: 0,
      description: "General description",
      specs: [
        { key: "fontSize", name: "Font size", description: "Base size", type: "slider", min: 12, max: 24, step: 1 },
      ],
    });
    settingsRegistry.register({
      id: "specs",
      label: "Specs section",
      group: "options",
      icon: "file-text",
      description: "Specs description",
      specs: [
        { key: "theme", name: "Theme choice", description: "Pick a theme", type: "dropdown", options: [{ label: "Dark", value: "dark" }, { label: "Light", value: "light" }] },
        { key: "autoCheckUpdates", name: "Automatic update checks", description: "Check for updates", type: "toggle" },
        { key: "fontSize", name: "Font size", description: "Base size", type: "slider", min: 12, max: 24, step: 1 },
      ],
    });

    let destroyedCount = 0;
    let seenQuery = "";
    settingsRegistry.register({
      id: "native",
      label: "Native section",
      group: "options",
      icon: "palette",
      description: "Mounted natively",
      mount: (container, ctx) => {
        const el = document.createElement("div");
        el.dataset.customSection = "true";
        const queryLive = document.createElement("span");
        queryLive.dataset.queryLive = "true";
        queryLive.textContent = ctx.query.get();
        const stop = ctx.query.subscribe((value) => {
          seenQuery = value;
          queryLive.textContent = value;
        });
        el.appendChild(queryLive);
        container.appendChild(el);
        return {
          destroy() {
            stop();
            destroyedCount += 1;
            el.remove();
          },
        };
      },
    });

    controller.setActiveSection("specs");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountSettingsContent(container, {
      controller,
      settingsData,
      registry: settingsRegistry,
    });

    expect(container.querySelector("h2")?.textContent).toBe("Specs section");
    expect(container.textContent).toContain("Specs description");
    expect(container.textContent).toContain("Theme choice");
    expect(container.textContent).toContain("Font size");

    controller.setSearchQuery("theme");
    const visibleRows = Array.from(
      container.querySelectorAll<HTMLElement>('[data-setting-key]'),
    ).filter((row) => !row.hidden);
    expect(visibleRows.map((row) => row.dataset.settingKey)).toEqual(["theme"]);

    const toggleEl = container.querySelector<HTMLButtonElement>(
      'button[role="switch"]',
    )!;
    expect(toggleEl.className).toContain("relative inline-block h-5 w-9");

    controller.setActiveSection("native");
    expect(toggleEl.isConnected).toBe(false);
    expect(container.querySelector('button[role="switch"]')).toBeNull();
    expect(container.querySelector("h2")?.textContent).toBe("Native section");
    expect(container.textContent).toContain("Mounted natively");
    expect(container.querySelector('[data-custom-section="true"]')).not.toBeNull();
    expect(container.querySelector('[data-setting-key="theme"]')).toBeNull();
    expect(
      container.querySelector('[data-query-live="true"]')?.textContent,
    ).toBe("theme");

    // The mounted native section keeps receiving live query updates.
    controller.setSearchQuery("font");
    expect(seenQuery).toBe("font");

    controller.setActiveSection("specs");
    expect(destroyedCount).toBe(1);
    expect(container.querySelector('[data-custom-section="true"]')).toBeNull();

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("falls back to General when the active section is missing", () => {
    settingsRegistry.register({
      id: "general",
      label: "General",
      group: "options",
      icon: "settings",
      specs: [{ key: "fontSize", name: "Font size", description: "Base size", type: "slider", min: 12, max: 24 }],
    });
    controller.dispose();
    controller = createSettingsViewController({
      registry: settingsRegistry,
      settingsData,
      initialSection: "missing",
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountSettingsContent(container, {
      controller,
      settingsData,
      registry: settingsRegistry,
    });
    expect(container.querySelector("h2")?.textContent).toBe("General");
    expect(container.textContent).toContain("Font size");
    handle.destroy();
    expect(container.children).toHaveLength(0);
  });
});

describe("native settings host signal wiring", () => {
  it("renders fields and reflects host signal updates through the store fallback", () => {
    const query = signal("");
    settingsRegistry.register({
      id: "general",
      label: "General",
      group: "options",
      icon: "settings",
      specs: [{ key: "fontSize", name: "Font size", description: "Base size", type: "slider", min: 12, max: 24 }],
    });
    controller.setActiveSection("general");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountSettingsContent(container, {
      controller,
      settingsData,
      registry: settingsRegistry,
    });
    const slider = container.querySelector<HTMLInputElement>(
      'input[type="range"]',
    )!;
    const fontSize = String(settingsData.getSnapshot().fontSize);
    expect(slider.value).toBe(fontSize);
    query.set("font");
    expect(slider.value).toBe(fontSize);
    handle.destroy();
  });
});
