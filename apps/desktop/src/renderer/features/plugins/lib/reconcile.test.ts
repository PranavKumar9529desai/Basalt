import { describe, expect, it } from "vitest";

import type { PluginInfo } from "../types";
import {
  contributionsFor,
  planPluginReconcile,
  sameContributions,
  type DynamicContributions,
  type PluginContributions,
} from "./reconcile";

const EMPTY_DYNAMIC: DynamicContributions = {
  commands: [],
  views: [],
  leaves: [],
};

function loadedPlugin(overrides: Partial<PluginInfo> = {}): PluginInfo {
  return {
    id: "p1",
    name: "Plugin One",
    version: "1.0.0",
    capabilities: [],
    status: { kind: "loaded" },
    dir: "/plugins/p1",
    commands: [
      { command_id: "p1:hello", title: "Hello", icon: "plug" },
    ],
    views: [{ view_id: "p1-dock", title: "Dock One", icon: "plug" }],
    leaves: [],
    ...overrides,
  } as PluginInfo;
}

function appliedOf(
  plugins: PluginInfo[],
  dynamic: DynamicContributions = EMPTY_DYNAMIC,
): Map<string, PluginContributions> {
  const applied = new Map<string, PluginContributions>();
  for (const plugin of plugins) {
    const contributions = contributionsFor(plugin, dynamic);
    if (contributions) applied.set(plugin.id, contributions);
  }
  return applied;
}

describe("planPluginReconcile", () => {
  it("applies every loaded plugin and opens its docks on first reconcile", () => {
    const plan = planPluginReconcile(
      new Map(),
      [loadedPlugin(), loadedPlugin({ id: "p2", name: "Two" })],
      EMPTY_DYNAMIC,
    );

    expect(plan.apply.map((entry) => entry.pluginId)).toEqual(["p1", "p2"]);
    expect(plan.dispose).toEqual([]);
    expect(plan.newDocks).toEqual([
      { pluginId: "p1", viewId: "p1-dock", title: "Dock One" },
      { pluginId: "p2", viewId: "p1-dock", title: "Dock One" },
    ]);
  });

  it("plans nothing when contributions are unchanged (fresh objects, same fields)", () => {
    const applied = appliedOf([loadedPlugin()]);
    const plan = planPluginReconcile(applied, [loadedPlugin()], EMPTY_DYNAMIC);

    expect(plan).toEqual({ apply: [], dispose: [], newDocks: [] });
  });

  it("toggling one plugin off disposes only that plugin", () => {
    const p1 = loadedPlugin();
    const p2 = loadedPlugin({ id: "p2", name: "Two" });
    const applied = appliedOf([p1, p2]);

    const plan = planPluginReconcile(
      applied,
      [loadedPlugin(), { ...p2, status: { kind: "disabled" } }],
      EMPTY_DYNAMIC,
    );

    expect(plan.apply).toEqual([]);
    expect(plan.dispose).toEqual(["p2"]);
    expect(plan.newDocks).toEqual([]);
  });

  it("changing one plugin re-applies only it and opens only its new docks", () => {
    const applied = appliedOf([
      loadedPlugin(),
      loadedPlugin({ id: "p2", name: "Two" }),
    ]);

    const changedP2 = loadedPlugin({
      id: "p2",
      name: "Two",
      views: [
        { view_id: "p1-dock", title: "Dock One", icon: "plug" },
        { view_id: "p2-extra", title: "Extra", icon: "plug" },
      ],
    });
    const plan = planPluginReconcile(
      applied,
      [loadedPlugin(), changedP2],
      EMPTY_DYNAMIC,
    );

    expect(plan.apply.map((entry) => entry.pluginId)).toEqual(["p2"]);
    expect(plan.dispose).toEqual([]);
    expect(plan.newDocks).toEqual([
      { pluginId: "p2", viewId: "p2-extra", title: "Extra" },
    ]);
  });

  it("a removed plugin is disposed; a failed plugin is never applied", () => {
    const applied = appliedOf([loadedPlugin()]);
    const plan = planPluginReconcile(
      applied,
      [
        loadedPlugin({
          id: "p3",
          name: "Three",
          status: { kind: "failed", reason: "boom" },
        }),
      ],
      EMPTY_DYNAMIC,
    );

    expect(plan.dispose).toEqual(["p1"]);
    expect(plan.apply).toEqual([]);
    expect(plan.newDocks).toEqual([]);
  });

  it("dynamic additions apply only their plugin and count as new docks", () => {
    const applied = appliedOf([loadedPlugin()]);
    const dynamic: DynamicContributions = {
      ...EMPTY_DYNAMIC,
      views: [
        { pluginId: "p1", viewId: "dyn-view", title: "Dynamic", icon: "plug" },
      ],
    };

    const plan = planPluginReconcile(applied, [loadedPlugin()], dynamic);

    expect(plan.apply.map((entry) => entry.pluginId)).toEqual(["p1"]);
    expect(plan.newDocks).toEqual([
      { pluginId: "p1", viewId: "dyn-view", title: "Dynamic" },
    ]);
  });

  it("re-registering identical dynamic contributions plans nothing", () => {
    const dynamic: DynamicContributions = {
      ...EMPTY_DYNAMIC,
      commands: [
        { pluginId: "p1", commandId: "p1:dyn", title: "Dyn", icon: "plug" },
      ],
    };
    const applied = appliedOf([loadedPlugin()], dynamic);
    const plan = planPluginReconcile(applied, [loadedPlugin()], dynamic);

    expect(plan).toEqual({ apply: [], dispose: [], newDocks: [] });
  });
});

describe("sameContributions", () => {
  it("compares fields, including leaf extensions order and uiDir", () => {
    const base = contributionsFor(
      loadedPlugin({
        leaves: [
          {
            leaf_type: "p1-leaf",
            name: "Leaf",
            extensions: [".a", ".b"],
            icon: "plug",
            ui_dir: null,
          },
        ],
      }),
      EMPTY_DYNAMIC,
    );
    expect(base).not.toBeNull();
    const changedExtensions = contributionsFor(
      loadedPlugin({
        leaves: [
          {
            leaf_type: "p1-leaf",
            name: "Leaf",
            extensions: [".b", ".a"],
            icon: "plug",
            ui_dir: null,
          },
        ],
      }),
      EMPTY_DYNAMIC,
    );
    expect(changedExtensions).not.toBeNull();
    expect(sameContributions(base!, changedExtensions!)).toBe(false);
    expect(sameContributions(base!, base!)).toBe(true);
  });
});
