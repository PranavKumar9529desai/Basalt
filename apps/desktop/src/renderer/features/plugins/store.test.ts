import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockListPlugins = vi.fn();
const mockSetPluginEnabled = vi.fn();
const mockPluginPromptResult = vi.fn();

vi.mock("./lib/api", () => ({
  listPlugins: (...args: unknown[]) => mockListPlugins(...args),
  setPluginEnabled: (...args: unknown[]) => mockSetPluginEnabled(...args),
  runPluginCommand: vi.fn(),
  dispatchPluginEvent: vi.fn(),
  pluginPromptResult: (...args: unknown[]) => mockPluginPromptResult(...args),
}));

import { usePluginsStore } from "./store";
import type { PluginInfo } from "./types";

const plugin = (id: string): PluginInfo =>
  ({ id, status: { kind: "loaded" } }) as unknown as PluginInfo;

const ribbon = {
  pluginId: "p1",
  icon: "plug",
  tooltip: "Run",
  commandId: "p1:run",
};

describe("usePluginsStore", () => {
  beforeEach(() => {
    vi.useRealTimers();
    mockListPlugins.mockReset();
    mockSetPluginEnabled.mockReset();
    mockPluginPromptResult.mockReset();
    mockPluginPromptResult.mockResolvedValue(undefined);
    usePluginsStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("pulls the plugin list and toggles enabled state", async () => {
    const loaded = [plugin("p1")];
    mockListPlugins.mockResolvedValue(loaded);

    await usePluginsStore.getState().loadPlugins();
    expect(usePluginsStore.getState().plugins).toBe(loaded);
    expect(usePluginsStore.getState().isLoading).toBe(false);
    expect(usePluginsStore.getState().error).toBeNull();

    const toggled = [plugin("p1"), plugin("p2")];
    mockSetPluginEnabled.mockResolvedValue(toggled);
    await usePluginsStore.getState().togglePlugin("p1", false);
    expect(mockSetPluginEnabled).toHaveBeenCalledWith("p1", false);
    expect(usePluginsStore.getState().plugins).toBe(toggled);
  });

  it("records load and toggle failures as error strings", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockListPlugins.mockRejectedValue(new Error("down"));

    await usePluginsStore.getState().loadPlugins();
    expect(usePluginsStore.getState().error).toBe("Failed to load plugins.");
    expect(usePluginsStore.getState().isLoading).toBe(false);

    mockSetPluginEnabled.mockRejectedValue(new Error("down"));
    await usePluginsStore.getState().togglePlugin("p1", true);
    expect(usePluginsStore.getState().error).toBe("Failed to toggle plugin.");
    errorSpy.mockRestore();
  });

  it("forwards registry contributions and cleans inactive plugins", () => {
    const store = usePluginsStore.getState();
    store.addRibbonItem(ribbon);
    store.addRibbonItem({ ...ribbon, pluginId: "p2" });
    store.setStatusBarItem({ pluginId: "p1", text: "ready", tooltip: "" });
    store.setStatusBarItem({
      pluginId: "p2",
      text: "other",
      tooltip: "",
    });
    store.addEditorExtension({
      pluginId: "p1",
      specKind: "widget",
      jsonPayload: "{}",
    });
    store.addEditorExtension({
      pluginId: "p2",
      specKind: "widget",
      jsonPayload: "{}",
    });

    store.cleanupInactivePlugins(new Set(["p1"]));

    const next = usePluginsStore.getState();
    expect(next.ribbonItems.map((r) => r.pluginId)).toEqual(["p1"]);
    expect(Object.keys(next.statusBarItems)).toEqual(["p1"]);
    expect(next.editorExtensions.map((e) => e.pluginId)).toEqual(["p1"]);

    next.removeRibbonItem("p1", "p1:run");
    next.removeStatusBarItem("p1");
    next.removeEditorExtensions("p1");
    const cleared = usePluginsStore.getState();
    expect(cleared.ribbonItems).toEqual([]);
    expect(cleared.statusBarItems).toEqual({});
    expect(cleared.editorExtensions).toEqual([]);
  });

  it("shows notices once per message and expires them by timeout", () => {
    vi.useFakeTimers();
    const store = usePluginsStore.getState();
    store.addNotice("Saved", 1000);
    store.addNotice("Saved", 1000);
    store.addNotice("Copied", 5000);

    const notices = usePluginsStore.getState().notices;
    expect(notices.map((n) => n.message)).toEqual(["Saved", "Copied"]);

    vi.advanceTimersByTime(1000);
    expect(usePluginsStore.getState().notices.map((n) => n.message)).toEqual([
      "Copied",
    ]);

    usePluginsStore.getState().removeNotice(notices[1]!.id);
    expect(usePluginsStore.getState().notices).toEqual([]);
  });

  it("opens and closes modals and resolves prompts through the api", async () => {
    const store = usePluginsStore.getState();
    store.openModal({ title: "Hi", body: "Body" });
    expect(usePluginsStore.getState().activeModal).toEqual({
      title: "Hi",
      body: "Body",
    });
    store.closeModal();
    expect(usePluginsStore.getState().activeModal).toBeNull();

    store.openPrompt({ id: 7, title: "Name?" });
    await store.resolvePrompt(7, "ada");
    expect(mockPluginPromptResult).toHaveBeenCalledWith(7, "ada");
    expect(usePluginsStore.getState().pendingPrompt).toBeNull();
  });

  it("reset clears ephemeral and registry state and drops in-flight pulls", async () => {
    const store = usePluginsStore.getState();
    store.addNotice("Saved");
    store.openModal({ title: "Hi", body: "Body" });
    store.openPrompt({ id: 1, title: "Name?" });
    store.addRibbonItem(ribbon);

    let resolveList: (value: PluginInfo[]) => void = () => {};
    mockListPlugins.mockImplementation(
      () =>
        new Promise<PluginInfo[]>((resolve) => {
          resolveList = resolve;
        }),
    );
    const pending = store.loadPlugins();

    store.reset();
    resolveList([plugin("stale")]);
    await pending;

    const next = usePluginsStore.getState();
    expect(next.notices).toEqual([]);
    expect(next.activeModal).toBeNull();
    expect(next.pendingPrompt).toBeNull();
    expect(next.ribbonItems).toEqual([]);
    expect(next.plugins).toEqual([]);
    expect(next.isLoading).toBe(false);
    expect(next.error).toBeNull();
  });
});
