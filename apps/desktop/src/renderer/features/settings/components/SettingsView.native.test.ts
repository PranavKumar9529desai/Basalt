// @vitest-environment jsdom
import type {
  AppHub,
  HostUpdateController,
  ViewMountContext,
  WorkspaceLeafHandle,
} from "@workspace/app-api";
import type { AppUpdateSnapshot, EndpointTables } from "@workspace/platform";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { DisposableStore, signal } from "@workspace/utils/pure";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { settingsCommandDeclarations } from "../lib/commands";
import { createCommunityRosterStore } from "../lib/communityPluginContext";
import { createLiveThemePreviewStore } from "../lib/liveThemePreviewCore";
import {
  createSettingsRegistry,
  type SettingsRegistry,
} from "../lib/registry";
import { registerSettingsSections } from "../lib/registrations";
import {
  createSettingsDataStore,
  type SettingsClientLike,
  type SettingsDataStore,
} from "../lib/settings-data";
import { createSettingsBasaltView } from "./SettingsView.native";

interface FakeSettingsHarness {
  readonly client: SettingsClientLike;
  readonly values: Record<string, unknown>;
  readonly writes: Array<[string, unknown]>;
}

function createFakeSettingsClient(): FakeSettingsHarness {
  const values: Record<string, unknown> = {};
  const writes: Array<[string, unknown]> = [];
  const listeners = new Set<
    (payload: { key: string; value: unknown }) => void
  >();
  const notify = (key: string, value: unknown) => {
    for (const listener of listeners) listener({ key, value });
  };
  const client: SettingsClientLike = {
    getAll: () => ({ ...values }),
    applyAll(incoming) {
      for (const [key, value] of Object.entries(incoming)) {
        values[key] = value;
        notify(key, value);
      }
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async set(key, value) {
      writes.push([key, value]);
      values[key] = value;
      notify(key, value);
    },
  };
  return { client, values, writes };
}

function makeEndpoints(): EndpointTables {
  const ok = async (value: unknown) => ({ ok: true as const, value });
  return {
    queries: {
      list_snippets: async () => ok([]),
      set_snippet_enabled: async () =>
        ok({ compiledCss: "", enabledSnippets: [] }),
      get_system_fonts: async () => ok(["Inter"]),
    },
  } as unknown as EndpointTables;
}

interface SettingsViewHarness {
  readonly settingsData: SettingsDataStore;
  readonly settingsRegistry: SettingsRegistry;
  readonly themePreview: ReturnType<typeof createLiveThemePreviewStore>;
  readonly settings: FakeSettingsHarness;
  readonly view: ReturnType<typeof createSettingsBasaltView>;
  readonly contentEl: HTMLDivElement;
  leafState(): Record<string, unknown>;
  cleanup(): void;
}

function makeHarness(
  initialState: Record<string, unknown> = {},
  options: { updates?: HostUpdateController } = {},
): SettingsViewHarness {
  const settingsRegistry = createSettingsRegistry();
  const settingsData = createSettingsDataStore();
  const settings = createFakeSettingsClient();
  const unbind = settingsData.bind(settings.client);
  const communityRoster = createCommunityRosterStore();
  const themePreview = createLiveThemePreviewStore({
    effects: {
      applyTheme() {},
      runTransition(_themeId, _shape, _origin, onComplete) {
        onComplete();
      },
      refreshEditorCaches() {},
    },
    getTransitionShape: () => undefined,
    setTheme() {},
  });
  registerSettingsSections({
    settingsRegistry,
    settingsData,
    themePreview,
    communityRoster,
  });
  registerSettingsSections({
    settingsRegistry,
    settingsData,
    themePreview,
    communityRoster,
  });

  const contentEl = document.createElement("div");
  document.body.appendChild(contentEl);
  const endpoints = makeEndpoints();
  let leafState: Record<string, unknown> = initialState;
  const leaf = {
    id: "settings-leaf",
    viewType: "settings",
    get state() {
      return leafState;
    },
    contentEl,
    pinned: false,
    getViewState: () => leafState.viewState,
    setViewState: (next: { state?: Record<string, unknown> }) => {
      if (next.state) leafState = next.state;
    },
    setTitle() {},
    focus() {},
    dispose() {},
  } as unknown as WorkspaceLeafHandle;
  const disposables = new DisposableStore();
  const ctx: ViewMountContext = {
    app: { endpoints, ...(options.updates ? { updates: options.updates } : {}) } as unknown as AppHub,
    leaf,
    disposables,
  };
  const view = createSettingsBasaltView({
    host: { settingsRegistry, settingsData },
    getEndpoints: () => endpoints,
  });
  view.mount(contentEl, ctx);

  return {
    settingsData,
    settingsRegistry,
    themePreview,
    settings,
    view,
    contentEl,
    leafState: () => leafState,
    cleanup: () => {
      view.dispose();
      disposables.dispose();
      unbind();
      settingsData.dispose();
      settingsRegistry.dispose();
      communityRoster.dispose();
      contentEl.remove();
    },
  };
}

function sectionButton(container: HTMLElement, id: string) {
  return container.querySelector<HTMLButtonElement>(
    `button[data-section-id="${id}"]`,
  );
}

function searchInput(container: HTMLElement) {
  return container.querySelector<HTMLInputElement>(
    'input[aria-label="Search settings"]',
  )!;
}

function typeSearch(input: HTMLInputElement, value: string): void {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function heading(container: HTMLElement): string {
  return container.querySelector("h2")?.textContent ?? "";
}

function findPluginRow(container: HTMLElement, pluginName: string) {
  return Array.from(container.querySelectorAll<HTMLElement>("div")).find(
    (candidate) =>
      candidate.querySelector('span[class*="sat-type-body"]')?.textContent ===
      pluginName,
  );
}

let harness: SettingsViewHarness | null = null;

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = () => {};
  }
});

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  harness?.cleanup();
  harness = null;
  document.body.innerHTML = "";
});

describe("settings BasaltView integration", () => {
  it("exposes the open-settings command and deep-links sections through view state", async () => {
    harness = makeHarness();
    const opened: Array<string | undefined> = [];
    const declarations = settingsCommandDeclarations(() => ({
      openSettings: (section?: string) => {
        opened.push(section);
        if (section) {
          harness!.view.updateState?.({
            viewState: { activeSection: section },
          });
        }
      },
      settingsData: harness!.settingsData,
      themePreview: harness!.themePreview,
    }));
    const open = declarations.find((d) => d.id === "app:open-settings")!;
    open.action();
    expect(opened).toEqual([undefined]);
    await vi.waitFor(() => {
      expect(heading(harness!.contentEl)).toBe("General");
    });

    harness.view.updateState?.({ viewState: { activeSection: "editor" } });
    await vi.waitFor(() =>
      expect(heading(harness!.contentEl)).toBe("Editor"),
    );
    expect(harness.view.getViewState?.()).toEqual({ activeSection: "editor" });

    harness.view.updateState?.({
      viewState: { activeSection: "files-links" },
    });
    await vi.waitFor(() =>
      expect(heading(harness!.contentEl)).toBe("Files and links"),
    );
    expect(harness.leafState().viewState).toMatchObject({
      activeSection: "files-links",
    });
  });

  it("renders every real section and writes settings through host data", async () => {
    harness = makeHarness();
    const container = harness.contentEl;
    for (const id of [
      "general",
      "appearance",
      "editor",
      "files-links",
      "hotkeys",
      "core-plugins",
      "community-plugins",
    ]) {
      expect(sectionButton(container, id), id).not.toBeNull();
    }
    for (const id of ["templates", "dailies", "tasks", "periodic-notes"]) {
      expect(sectionButton(container, id), id).not.toBeNull();
    }
    for (const id of [
      "backlinks",
      "canvas",
      "command-palette",
      "file-recovery",
      "graph",
      "quick-switcher",
    ]) {
      expect(sectionButton(container, id), id).toBeNull();
    }
    expect(heading(container)).toBe("General");
    expect(container.textContent).not.toContain("Automatic updates");
    expect(container.textContent).toContain("Graphics acceleration");
    expect(
      container.querySelector('[data-setting-key="autoUpdates"]'),
    ).toBeNull();
    expect(container.textContent).not.toContain("Core plugin enabled state");
    expect(
      container.querySelector('[data-setting-key="gpuPreference"]'),
    ).not.toBeNull();

    sectionButton(container, "appearance")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("Appearance"));
    expect(
      container.querySelector("[data-theme-specimen-grid]"),
    ).not.toBeNull();
    expect(
      container.querySelector('button[aria-label="Open theme picker"]'),
    ).not.toBeNull();
    expect(container.textContent).not.toContain("Base color scheme");
    expect(
      container.querySelector('[data-setting-key="gpuPreference"]'),
    ).toBeNull();

    sectionButton(container, "general")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("General"));
    const row = container.querySelector<HTMLElement>(
      '[data-setting-key="earlyAccess"]',
    )!;
    const earlyAccessSwitch =
      row.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(earlyAccessSwitch.className).toContain(
      "relative inline-block h-5 w-9",
    );
    earlyAccessSwitch.click();
    await vi.waitFor(() => {
      expect(harness!.settings.writes).toContainEqual(["earlyAccess", true]);
      expect(harness!.settingsData.get("earlyAccess")).toBe(true);
    });
  });

  it("filters cards and sidebar, shows tabular hit counts, and auto-jumps without losing search focus", async () => {
    harness = makeHarness();
    const container = harness.contentEl;
    const input = searchInput(container);

    typeSearch(input, "vim");
    await vi.waitFor(() => expect(heading(container)).toBe("Editor"));
    expect(document.activeElement).toBe(input);
    expect(
      container.querySelector('[data-setting-key="vimMode"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-setting-key="vimMode"] mark')
        ?.textContent,
    ).toBe("Vim");
    const editorButton = sectionButton(container, "editor")!;
    expect(editorButton.getAttribute("aria-current")).toBe("true");
    expect(sectionButton(container, "general")!.hidden).toBe(true);
    const count = editorButton.querySelector<HTMLElement>("span:last-child")!;
    expect(count.textContent).toBe("1");
    expect(count.className).toContain("tabular-nums");

    typeSearch(input, "theme");
    await vi.waitFor(() => expect(heading(container)).toBe("Appearance"));
    expect(document.activeElement).toBe(input);

    const clear = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear settings search"]',
    )!;
    clear.click();
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    await vi.waitFor(() =>
      expect(sectionButton(container, "general")!.hidden).toBe(false),
    );
  });

  it("tracks dynamic core-plugin enablement and falls back to General when the active section disappears", async () => {
    harness = makeHarness();
    const container = harness.contentEl;
    sectionButton(container, "core-plugins")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("Core plugins"));

    const templatesRow = findPluginRow(container, "Templates")!;
    expect(templatesRow).toBeDefined();
    templatesRow
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Open Templates settings"]',
      )!
      .click();
    await vi.waitFor(() => expect(heading(container)).toBe("Templates"));
    expect(
      sectionButton(container, "templates")?.getAttribute("aria-current"),
    ).toBe("true");

    const current = harness.settingsData.get("enabledPlugins") as Record<
      string,
      boolean
    >;
    harness.settingsData.write("enabledPlugins", {
      ...current,
      templates: false,
    });
    await vi.waitFor(() => expect(heading(container)).toBe("General"));
    expect(sectionButton(container, "templates")).toBeNull();

    sectionButton(container, "core-plugins")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("Core plugins"));
    findPluginRow(container, "Templates")!
      .querySelector<HTMLButtonElement>('button[role="switch"]')!
      .click();
    await vi.waitFor(() => {
      expect(sectionButton(container, "templates")).not.toBeNull();
    });
    const enabled = harness.settingsData.get("enabledPlugins") as Record<
      string,
      boolean
    >;
    expect(enabled.templates).toBe(true);
  });

  it("persists activeSection through leaf view state across remount", async () => {
    harness = makeHarness();
    const container = harness.contentEl;
    sectionButton(container, "editor")!.click();
    await vi.waitFor(() => expect(heading(container)).toBe("Editor"));
    expect(harness.view.getViewState?.()).toEqual({ activeSection: "editor" });
    expect(harness.leafState().viewState).toMatchObject({
      activeSection: "editor",
    });

    harness.view.updateState?.({
      viewState: { activeSection: "files-links" },
    });
    await vi.waitFor(() => expect(heading(container)).toBe("Files and links"));

    const persistedState = JSON.parse(
      JSON.stringify(harness.leafState()),
    ) as Record<string, unknown>;
    expect(persistedState.viewState).toEqual({
      activeSection: "files-links",
    });
    harness.cleanup();
    harness = null;
    document.body.innerHTML = "";

    harness = makeHarness(persistedState);
    await vi.waitFor(() =>
      expect(heading(harness!.contentEl)).toBe("Files and links"),
    );
  });

  it("switches between floating two-column wide nav and narrow top bar at 720px", async () => {
    harness = makeHarness();
    const container = harness.contentEl;
    const root = container.querySelector<HTMLElement>(
      "[data-basalt-settings]",
    )!;
    expect(root.dataset.settingsLayout).toBe("wide");
    expect(container.querySelector("[data-settings-nav]")).not.toBeNull();
    expect(container.querySelector("[data-settings-topbar]")).toBeNull();

    root.getBoundingClientRect = () =>
      ({
        width: 600,
        height: 600,
        top: 0,
        left: 0,
        bottom: 600,
        right: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    window.dispatchEvent(new Event("resize"));
    await vi.waitFor(() => expect(root.dataset.settingsLayout).toBe("narrow"));
    expect(container.querySelector("[data-settings-nav]")).toBeNull();
    expect(container.querySelector("[data-settings-topbar]")).not.toBeNull();
    expect(
      container.querySelector('button[aria-label="Settings section"]'),
    ).not.toBeNull();

    const agent = createAgent({ allow: () => true });
    const selectEntry = agent
      .snapshot()
      .find(
        (entry) =>
          entry.component === "select" && entry.label === "Settings section",
      );
    expect(selectEntry).toBeDefined();
    await agent.act({
      steps: [{ ref: selectEntry!.ref, action: "setOpen", args: [true] }],
    });
    const openSelect = agent
      .snapshot()
      .find(
        (entry) =>
          entry.component === "select" && entry.label === "Settings section",
      )!;
    const act = await agent.act({
      steps: [
        { ref: openSelect.ref, action: "setValue", args: ["editor"] },
      ],
    });
    expect(act.ok, JSON.stringify(act)).toBe(true);
    await vi.waitFor(() => expect(heading(container)).toBe("Editor"));

    root.getBoundingClientRect = () =>
      ({
        width: 900,
        height: 600,
        top: 0,
        left: 0,
        bottom: 600,
        right: 900,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    window.dispatchEvent(new Event("resize"));
    await vi.waitFor(() => expect(root.dataset.settingsLayout).toBe("wide"));
    expect(container.querySelector("[data-settings-nav]")).not.toBeNull();
    expect(container.querySelector("[data-settings-topbar]")).toBeNull();
    expect(heading(container)).toBe("Editor");
  });

  it("renders the Updates group from the host app update controller and wires actions", async () => {
    const state = signal<AppUpdateSnapshot>({
      status: "idle",
      currentVersion: "0.11.0",
      availableVersion: null,
      releaseDate: null,
      releaseNotes: null,
      releaseUrl: null,
      progress: null,
      error: null,
      autoCheckUpdates: true,
      canAutoInstall: true,
      supported: true,
    });
    const calls: string[] = [];
    const updates: HostUpdateController = {
      state,
      getState: () => state.peek(),
      async checkNow() {
        calls.push("check");
        state.set({
          ...state.peek(),
          status: "checking",
        });
        return state.peek();
      },
      async download() {
        calls.push("download");
        return state.peek();
      },
      async installOrOpenRelease() {
        calls.push("install");
        return state.peek();
      },
      async setAutoCheckUpdates(enabled: boolean) {
        calls.push(`auto:${enabled}`);
        state.set({ ...state.peek(), autoCheckUpdates: enabled });
      },
    };
    harness = makeHarness({}, { updates });
    const container = harness.contentEl;

    expect(container.textContent).toContain("Updates");
    expect(
      container.querySelector("[data-basalt-update-current-version]")
        ?.textContent,
    ).toBe("v0.11.0");

    container
      .querySelector<HTMLButtonElement>("[data-basalt-update-auto-check]")!
      .click();
    await vi.waitFor(() => expect(calls).toContain("auto:false"));

    container
      .querySelector<HTMLButtonElement>("[data-basalt-update-check]")!
      .click();
    await vi.waitFor(() => {
      expect(calls).toContain("check");
      expect(container.textContent).toContain("Checking for updates…");
    });

    state.set({
      ...state.peek(),
      status: "available",
      availableVersion: "0.12.0",
    });
    await vi.waitFor(() =>
      expect(container.textContent).toContain("Update v0.12.0 available"),
    );
    container
      .querySelector<HTMLButtonElement>("[data-basalt-update-primary]")!
      .click();
    await vi.waitFor(() => expect(calls).toContain("download"));
  });

  it("keeps settings controls agent-legible through ui_snapshot and ui_act", async () => {
    harness = makeHarness();
    const container = harness.contentEl;
    const agent = createAgent({ allow: () => true });
    const snapshot = agent.snapshot();
    expect(
      snapshot.find(
        (entry) =>
          entry.component === "input" && entry.label === "Search settings",
      ),
    ).toBeDefined();
    const editorButton = snapshot.find(
      (entry) =>
        entry.component === "button" && entry.label === "Editor",
    );
    expect(editorButton).toBeDefined();
    const press = await agent.act({
      steps: [{ ref: editorButton!.ref, action: "press" }],
    });
    expect(press.ok).toBe(true);
    await vi.waitFor(() => expect(heading(container)).toBe("Editor"));

    const vimToggle = agent
      .snapshot()
      .find(
        (entry) =>
          entry.component === "switch" && entry.label === "Vim key bindings",
      );
    expect(vimToggle).toBeDefined();
    const toggle = await agent.act({
      steps: [{ ref: vimToggle!.ref, action: "setChecked", args: [true] }],
    });
    expect(toggle.ok).toBe(true);
    await vi.waitFor(() => {
      expect(harness!.settingsData.get("vimMode")).toBe(true);
    });
  });
});
