import { describe, expect, it } from "vitest";

import type { PluginInfo } from "../types";
import {
  emptyPluginRegistry,
  withEditorExtension,
  withInactivePluginsRemoved,
  withPlugins,
  withRibbonItem,
  withStatusBarItem,
  withoutEditorExtensions,
  withoutRibbonItem,
  withoutStatusBarItem,
} from "./registry";

const plugin = (id: string): PluginInfo =>
  ({ id, status: { kind: "loaded" } }) as unknown as PluginInfo;

const ribbon = {
  pluginId: "p1",
  icon: "plug",
  tooltip: "Run",
  commandId: "p1:run",
};

const statusItem = { pluginId: "p1", text: "ready", tooltip: "" };

const editorExt = { pluginId: "p1", specKind: "widget", jsonPayload: "{}" };

describe("plugin registry transitions", () => {
  it("starts empty and replaces the plugin list", () => {
    const empty = emptyPluginRegistry();
    expect(empty).toEqual({
      plugins: [],
      ribbonItems: [],
      statusBarItems: {},
      editorExtensions: [],
    });

    const list = [plugin("p1")];
    const next = withPlugins(empty, list);
    expect(next.plugins).toBe(list);
    expect(withPlugins(next, list)).toBe(next);
  });

  it("upserts ribbon items by plugin and command", () => {
    const first = withRibbonItem(emptyPluginRegistry(), ribbon);
    expect(first.ribbonItems).toEqual([ribbon]);

    const updated = { ...ribbon, tooltip: "Run again" };
    const second = withRibbonItem(first, updated);
    expect(second.ribbonItems).toEqual([updated]);

    const other = { ...ribbon, commandId: "p1:other" };
    expect(withRibbonItem(second, other).ribbonItems).toHaveLength(2);
  });

  it("removes ribbon items and keeps the snapshot when absent", () => {
    const seeded = withRibbonItem(emptyPluginRegistry(), ribbon);
    const removed = withoutRibbonItem(seeded, "p1", "p1:run");
    expect(removed.ribbonItems).toEqual([]);
    expect(withoutRibbonItem(removed, "p1", "p1:run")).toBe(removed);
  });

  it("sets and removes status bar items by plugin", () => {
    const seeded = withStatusBarItem(emptyPluginRegistry(), statusItem);
    expect(seeded.statusBarItems).toEqual({ p1: statusItem });

    const removed = withoutStatusBarItem(seeded, "p1");
    expect(removed.statusBarItems).toEqual({});
    expect(withoutStatusBarItem(removed, "p1")).toBe(removed);
  });

  it("appends and removes editor extensions by plugin", () => {
    const seeded = withEditorExtension(emptyPluginRegistry(), editorExt);
    expect(seeded.editorExtensions).toEqual([editorExt]);

    const removed = withoutEditorExtensions(seeded, "p1");
    expect(removed.editorExtensions).toEqual([]);
    expect(withoutEditorExtensions(removed, "p1")).toBe(removed);
  });

  it("drops registrations from inactive plugins only", () => {
    let snapshot = emptyPluginRegistry();
    snapshot = withRibbonItem(snapshot, ribbon);
    snapshot = withRibbonItem(snapshot, { ...ribbon, pluginId: "p2" });
    snapshot = withStatusBarItem(snapshot, statusItem);
    snapshot = withStatusBarItem(snapshot, {
      pluginId: "p2",
      text: "other",
      tooltip: "",
    });
    snapshot = withEditorExtension(snapshot, editorExt);
    snapshot = withEditorExtension(snapshot, {
      ...editorExt,
      pluginId: "p2",
    });

    const cleaned = withInactivePluginsRemoved(snapshot, new Set(["p1"]));
    expect(cleaned.ribbonItems.map((r) => r.pluginId)).toEqual(["p1"]);
    expect(Object.keys(cleaned.statusBarItems)).toEqual(["p1"]);
    expect(cleaned.editorExtensions.map((e) => e.pluginId)).toEqual(["p1"]);
    expect(withInactivePluginsRemoved(cleaned, new Set(["p1"]))).toBe(cleaned);
  });
});
