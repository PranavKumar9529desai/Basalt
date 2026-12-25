// @vitest-environment jsdom
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { settingsRegistry } from "../lib/registry";
import { useSettingsStore } from "../lib/settings-data";
import { useSettingsModalStore } from "../store";
import { mountSettingsNav } from "./SettingsNav.native";

const originalValues = useSettingsStore.getState().values;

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
  useSettingsStore.setState({ values: originalValues });
  document.body.innerHTML = "";
});

function registerOptionsSections() {
  settingsRegistry.register({
    id: "alpha",
    label: "Alpha settings",
    group: "options",
    icon: "settings",
    order: 1,
    specs: [
      { name: "Widget mode", description: "Configure widget", type: "toggle" },
    ],
  });
  settingsRegistry.register({
    id: "beta",
    label: "Beta settings",
    group: "options",
    icon: "palette",
    order: 2,
    specs: [
      { name: "Canvas layout", description: "Arrange canvas", type: "toggle" },
    ],
  });
  settingsRegistry.register({
    id: "gated",
    label: "Gated plugin",
    group: "core-plugins",
    icon: "puzzle",
    pluginId: "gated",
    isEnabled: () =>
      (useSettingsStore.getState().values.enabledPlugins as Record<string, boolean>)
        ?.gated !== false,
  });
}

describe("native Settings navigation", () => {
  it("renders grouped sections, navigates by press, and filters with hit counts", () => {
    registerOptionsSections();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountSettingsNav(container, { autoFocusSearch: false });

    const alphaBtn = container.querySelector<HTMLButtonElement>(
      'button[data-section-id="alpha"]',
    )!;
    const betaBtn = container.querySelector<HTMLButtonElement>(
      'button[data-section-id="beta"]',
    )!;
    expect(alphaBtn.textContent).toContain("Alpha settings");
    expect(betaBtn.textContent).toContain("Beta settings");
    expect(container.textContent).toContain("Options");
    expect(container.textContent).toContain("Core plugins");
    expect(container.textContent).toContain("Community plugins");
    expect(container.textContent).toContain("No community plugins installed");

    const agent = createAgent({ allow: () => true });
    const entry = agent
      .snapshot()
      .find(
        (item) =>
          item.component === "button" && item.label === "Alpha settings",
      );
    expect(entry).toBeDefined();

    alphaBtn.click();
    expect(useSettingsModalStore.getState().activeSection).toBe("alpha");
    expect(alphaBtn.getAttribute("aria-current")).toBe("true");
    expect(betaBtn.hasAttribute("aria-current")).toBe(false);

    const search = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search settings"]',
    )!;
    search.value = "widget";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(alphaBtn.hidden).toBe(false);
    expect(betaBtn.hidden).toBe(true);
    expect(alphaBtn.textContent).toContain("1");

    search.value = "";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(betaBtn.hidden).toBe(false);

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("reacts to plugin enable predicates and registers/unregisters live", () => {
    registerOptionsSections();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountSettingsNav(container, { autoFocusSearch: false });

    const gatedBtn = () =>
      container.querySelector<HTMLButtonElement>(
        'button[data-section-id="gated"]',
      );
    expect(gatedBtn()).not.toBeNull();

    useSettingsStore.setState((state) => ({
      values: {
        ...state.values,
        enabledPlugins: { ...(state.values.enabledPlugins as Record<string, boolean>), gated: false },
      },
    }));
    expect(gatedBtn()).toBeNull();

    settingsRegistry.unregister("alpha");
    expect(
      container.querySelector('button[data-section-id="alpha"]'),
    ).toBeNull();

    handle.destroy();
  });
});
