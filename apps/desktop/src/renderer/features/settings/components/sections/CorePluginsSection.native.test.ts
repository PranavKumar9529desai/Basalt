// @vitest-environment jsdom
import {
  signal,
  type ReadonlySignal,
  type Signal,
} from "@workspace/utils/pure";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSettingsRegistry, type SettingsRegistry } from "../../lib/registry";
import {
  createSettingsDataStore,
  type SettingsClientLike,
  type SettingsDataStore,
} from "../../lib/settings-data";
import {
  createSettingsModalStore,
  type SettingsModalController,
} from "../../store";
import {
  CORE_PLUGINS,
  mountCorePluginsSection,
} from "./CorePluginsSection.native";

let settingsRegistry: SettingsRegistry;
let settingsModalStore: SettingsModalController;
let settingsData: SettingsDataStore;
let unbindClient: (() => void) | undefined;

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
  unbindClient?.();
  unbindClient = undefined;
  settingsRegistry.dispose();
  settingsModalStore.dispose();
  settingsData.dispose();
  document.body.innerHTML = "";
});

function createHostHarness(initialEnabled: Record<string, boolean>) {
  const values: Record<string, unknown> = {
    enabledPlugins: { ...initialEnabled },
  };
  const signals = new Map<string, Signal<unknown>>();
  const writes: Array<[string, unknown]> = [];
  const listeners = new Set<(payload: { key: string; value: unknown }) => void>();
  const signalFor = (key: string): Signal<unknown> => {
    let sig = signals.get(key);
    if (!sig) {
      sig = signal(values[key]);
      signals.set(key, sig);
    }
    return sig;
  };
  const client: SettingsClientLike = {
    getAll: () => ({ ...values }),
    applyAll(incoming) {
      for (const [key, value] of Object.entries(incoming)) {
        values[key] = value;
        signalFor(key).set(value);
      }
    },
    signal<T>(key: string): ReadonlySignal<T> {
      return signalFor(key) as unknown as ReadonlySignal<T>;
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async set(key, value) {
      writes.push([key, value]);
      values[key] = value;
      signalFor(key).set(value);
      for (const listener of listeners) listener({ key, value });
    },
  };
  return { client, values, signals, writes };
}

function findPluginRow(
  container: HTMLElement,
  pluginName: string,
): HTMLElement {
  const row = Array.from(container.querySelectorAll("div")).find(
    (candidate) =>
      candidate.querySelector('span[class*="sat-type-body"]')?.textContent ===
      pluginName,
  );
  if (!row) throw new Error(`Missing core plugin row: ${pluginName}`);
  return row as HTMLElement;
}

function rowSwitch(row: HTMLElement): HTMLButtonElement {
  const toggle = row.querySelector<HTMLButtonElement>('button[role="switch"]');
  if (!toggle) throw new Error("Missing core plugin toggle");
  return toggle;
}

describe("native Core plugins settings section", () => {
  it("renders every core plugin, gates gear buttons on registry sections, and opens sections", () => {
    settingsRegistry.register({
      id: "templates",
      label: "Templates",
      group: "core-plugins",
      icon: "clipboard-list",
      pluginId: "templates",
    });
    settingsRegistry.register({
      id: "dailies",
      label: "Daily notes",
      group: "core-plugins",
      icon: "calendar",
      pluginId: "dailies",
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountCorePluginsSection(container, { settingsData, settingsModal: settingsModalStore, registry: settingsRegistry });
    try {
      expect(container.textContent).toContain(CORE_PLUGINS[0].description);
      for (const plugin of CORE_PLUGINS) {
        expect(findPluginRow(container, plugin.name)).toBeDefined();
      }

      const templatesRow = findPluginRow(container, "Templates");
      const templatesGear = templatesRow.querySelector<HTMLButtonElement>(
        'button[aria-label="Open Templates settings"]',
      )!;
      expect(templatesGear.hidden).toBe(false);
      templatesGear.click();
      expect(settingsModalStore.getState().activeSection).toBe("templates");

      const dailiesRow = findPluginRow(container, "Daily notes");
      dailiesRow
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Open Daily notes settings"]',
        )!
        .click();
      expect(settingsModalStore.getState().activeSection).toBe("dailies");

      const backlinksGear = findPluginRow(container, "Backlinks").querySelector<HTMLButtonElement>(
        'button[aria-label="Open Backlinks settings"]',
      )!;
      expect(backlinksGear.hidden).toBe(true);

      // Registering a new settings section reveals its gear live.
      settingsRegistry.register({
        id: "backlinks",
        label: "Backlinks",
        group: "core-plugins",
        icon: "link",
        pluginId: "backlinks",
      });
      expect(backlinksGear.hidden).toBe(false);
    } finally {
      handle.destroy();
    }
    expect(container.children).toHaveLength(0);
  });

  it("writes enable toggles through the bound host client and projects host signal changes", async () => {
    const harness = createHostHarness({ templates: false, graph: false });
    unbindClient = settingsData.bind(harness.client);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountCorePluginsSection(container, { settingsData, settingsModal: settingsModalStore, registry: settingsRegistry });
    try {
      const templatesRow = findPluginRow(container, "Templates");
      const templatesToggle = rowSwitch(templatesRow);
      expect(templatesToggle.getAttribute("aria-checked")).toBe("false");
      expect(
        templatesToggle.getAttribute("aria-labelledby"),
      ).toBe(
        templatesRow.querySelector('span[class*="sat-type-body"]')!.id,
      );

      const backlinksToggle = rowSwitch(findPluginRow(container, "Backlinks"));
      expect(backlinksToggle.getAttribute("aria-checked")).toBe("true");

      templatesToggle.click();
      await Promise.resolve();
      expect(harness.writes).toContainEqual([
        "enabledPlugins",
        { templates: true, graph: false },
      ]);
      expect(
        (harness.values.enabledPlugins as Record<string, boolean>).templates,
      ).toBe(true);
      expect(templatesToggle.getAttribute("aria-checked")).toBe("true");

      // Host-side signal change updates the toggle without a local click.
      harness.signals.get("enabledPlugins")?.set({
        templates: true,
        graph: true,
      });
      expect(rowSwitch(findPluginRow(container, "Graph view")).getAttribute(
        "aria-checked",
      )).toBe("true");

      // Switching off writes the merged map through the host client.
      rowSwitch(findPluginRow(container, "Graph view")).click();
      await Promise.resolve();
      expect(harness.writes).toContainEqual([
        "enabledPlugins",
        { templates: true, graph: false },
      ]);
    } finally {
      handle.destroy();
    }
    expect(container.children).toHaveLength(0);
  });
});
