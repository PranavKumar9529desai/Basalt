import { describe, expect, it, vi } from "vitest";
import type { PluginInfo } from "./types";
import type { PluginHostClientLike } from "./lib/pluginClientState";
import { emptyPluginRegistry } from "./lib/registry";
import {
  activatePluginsRuntime,
  pluginsRuntimeDescriptor,
} from "./runtime";

function loadedPlugin(id: string): PluginInfo {
  return {
    id,
    name: id,
    version: "1.0.0",
    capabilities: [],
    status: { kind: "loaded" },
    dir: `/plugins/${id}`,
    commands: [{ command_id: `${id}:run`, title: "Run", icon: "plug" }],
    views: [],
    leaves: [],
  } as unknown as PluginInfo;
}

function fakeClient(plugins: PluginInfo[] = [loadedPlugin("p1")]): PluginHostClientLike {
  const registry = { ...emptyPluginRegistry(), plugins };
  return {
    registry,
    plugins,
    isLoading: false,
    error: null,
    subscribe: () => () => {},
    loadPlugins: async () => plugins,
    setEnabled: async () => plugins,
  } as unknown as PluginHostClientLike;
}

const EMPTY_DYNAMIC = { commands: [], views: [], leaves: [] };

describe("plugins runtime activation", () => {
  it("exposes descriptor metadata and parses payloads/registry transitions", () => {
    expect(pluginsRuntimeDescriptor).toMatchObject({ id: "plugins", name: "plugins" });
    expect(pluginsRuntimeDescriptor.activate).toBe(activatePluginsRuntime);
    const runtime = activatePluginsRuntime();
    expect(runtime.id).toBe("plugins");
    expect(runtime.parsePayload('{"a":1}')).toEqual({ a: 1 });
    expect(runtime.parsePayload("not-json")).toBe("not-json");

    runtime.controller.updatePlugins([loadedPlugin("p1")]);
    runtime.controller.upsertRibbonItem({
      pluginId: "p1",
      icon: "plug",
      tooltip: "Run",
      commandId: "p1:run",
    });
    runtime.controller.upsertStatusBarItem({
      pluginId: "p1",
      text: "ready",
      tooltip: "",
    });
    runtime.controller.addEditorExtension({
      pluginId: "p1",
      specKind: "widget",
      jsonPayload: "{}",
    });
    expect(runtime.getRegistrySnapshot().ribbonItems).toHaveLength(1);
    expect(runtime.getRegistrySnapshot().statusBarItems.p1?.text).toBe("ready");
    expect(runtime.getRegistrySnapshot().editorExtensions).toHaveLength(1);

    runtime.controller.pruneInactivePlugins(new Set<string>());
    expect(runtime.getRegistrySnapshot().ribbonItems).toEqual([]);
    expect(runtime.getRegistrySnapshot().statusBarItems).toEqual({});
    runtime.dispose();
  });

  it("reconciles contributions and tracks only applied plugins", () => {
    const runtime = activatePluginsRuntime();
    const plugin = loadedPlugin("p1");
    const plan = runtime.applyReconcile([plugin], EMPTY_DYNAMIC);
    expect(plan.apply.map((entry) => entry.pluginId)).toEqual(["p1"]);
    expect(runtime.controller.getAppliedContributions("p1")?.commands[0]).toMatchObject({
      id: "p1:run",
    });

    const unchanged = runtime.applyReconcile([loadedPlugin("p1")], EMPTY_DYNAMIC);
    expect(unchanged).toEqual({ apply: [], dispose: [], newDocks: [] });

    const disabled = { ...plugin, status: { kind: "disabled" } } as PluginInfo;
    const removed = runtime.applyReconcile([disabled], EMPTY_DYNAMIC);
    expect(removed.dispose).toEqual(["p1"]);
    expect(runtime.controller.appliedPluginIds()).toEqual([]);
    runtime.dispose();
  });

  it("binds a client and forwards events only while an active plugin is loaded", () => {
    const dispatch = vi.fn(async () => {});
    const runtime = activatePluginsRuntime({ dispatch });
    const client = fakeClient([loadedPlugin("p1")]);
    const cleanup = runtime.bindClient(client);
    expect(runtime.controller.getClient()).toBe(client);
    expect(runtime.controller.getPluginViewSnapshot().plugins).toHaveLength(1);

    const received: unknown[] = [];
    const unsubscribe = runtime.controller.on("change", (payload) => {
      received.push(payload);
    });
    runtime.emit("change", { ok: true });
    expect(received).toEqual([{ ok: true }]);
    expect(dispatch).toHaveBeenCalledWith("change", '{"ok":true}');

    runtime.emitLocal("change", "local");
    expect(received).toEqual([{ ok: true }, "local"]);
    expect(dispatch).toHaveBeenCalledTimes(1);

    cleanup();
    expect(runtime.controller.getClient()).toBeNull();
    runtime.emit("change", "after-unbind");
    expect(dispatch).toHaveBeenCalledTimes(1);

    unsubscribe();
    runtime.dispose();
  });

  it("resets state and fences all mutating/dispatch paths after dispose", () => {
    const dispatch = vi.fn(async () => {});
    const runtime = activatePluginsRuntime({ dispatch });
    runtime.bindClient(fakeClient());
    runtime.controller.updatePlugins([loadedPlugin("p1")]);
    const handler = vi.fn();
    runtime.controller.on("evt", handler);
    runtime.emitLocal("evt", 1);
    expect(handler).toHaveBeenCalledTimes(1);

    runtime.reset();
    expect(runtime.getRegistrySnapshot().plugins).toEqual([]);
    expect(runtime.controller.getClient()).toBeNull();
    expect(runtime.controller.getAppliedContributions("p1")).toBeUndefined();
    runtime.emitLocal("evt", 2);
    expect(handler).toHaveBeenCalledTimes(1);

    runtime.controller.updatePlugins([loadedPlugin("p2")]);
    runtime.dispose();
    expect(runtime.getRegistrySnapshot().plugins).toEqual([]);
    const noop = runtime.bindClient(fakeClient());
    noop();
    expect(runtime.controller.getClient()).toBeNull();
    runtime.emit("evt", 3);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
