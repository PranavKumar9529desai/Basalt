/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PluginInfo } from "./types";

type BridgeModule = typeof import("../../shared/session/pluginBridge");
type ClientModule = typeof import("../../shared/app/PluginHostClient");
type PluginHostClientInstance = InstanceType<
  ClientModule["PluginHostClient"]
>;

const h = vi.hoisted(() => ({
  handlers: new Map<string, (payload: never) => void>(),
  applies: [] as string[],
  disposals: [] as string[],
  leaves: [] as Array<{ viewType: string }>,
  createdLeaves: [] as string[],
  current: [] as unknown[],
  runtime: null as unknown,
}));

vi.mock("@workspace/platform", () => ({
  listen: (topic: string, handler: (payload: never) => void) => {
    h.handlers.set(topic, handler);
    return Promise.resolve(() => {
      h.handlers.delete(topic);
    });
  },
}));

vi.mock("@workspace/ui/components/icons", () => ({
  resolveIcon: () => ({}),
}));

vi.mock("./lib/api", () => ({
  pluginPromptResult: async () => undefined,
}));

vi.mock("./components/PluginViewHost", () => ({
  PluginViewHost: () => null,
}));

vi.mock("../../shared/components/PluginIframeLeaf", () => ({
  PluginIframeLeaf: () => null,
}));

vi.mock("../../shared/components/PluginLeafHost", () => ({
  PluginLeafHost: () => null,
}));

vi.mock("../../shared/services/contributionHostInstance", () => ({
  pluginOwner: (id: string) => ({ id, kind: "plugin" as const }),
}));

vi.mock("../../shared/actions/appRuntimeRef", () => ({
  getAppRuntime: () => h.runtime,
}));

function fakeContributionHost() {
  return {
    apply: (owner: { id: string }) => {
      h.applies.push(owner.id);
      return {
        dispose: () => {
          h.disposals.push(owner.id);
        },
      };
    },
  } as never;
}

async function loadModules(): Promise<{
  startPluginBridge: BridgeModule["startPluginBridge"];
  PluginHostClient: ClientModule["PluginHostClient"];
}> {
  const bridge = await import("../../shared/session/pluginBridge");
  const client = await import("../../shared/app/PluginHostClient");
  return {
    startPluginBridge: bridge.startPluginBridge,
    PluginHostClient: client.PluginHostClient,
  };
}

function plugin(
  id: string,
  dockId: string,
  status: PluginInfo["status"] = { kind: "loaded" },
): PluginInfo {
  return {
    id,
    name: `Plugin ${id}`,
    version: "1.0.0",
    capabilities: [],
    status,
    dir: `/plugins/${id}`,
    commands: [{ command_id: `${id}:hello`, title: "Hello", icon: "plug" }],
    views: [{ view_id: dockId, title: `Dock ${dockId}`, icon: "plug" }],
    leaves: [],
  } as PluginInfo;
}

function fakeWorkspace() {
  return {
    getLeavesOfType: (viewType: string) =>
      h.leaves.filter((leaf) => leaf.viewType === viewType),
    getLeaf: (options: { viewType: string }) => {
      h.createdLeaves.push(options.viewType);
      const leaf = { viewType: options.viewType };
      h.leaves.push(leaf);
      return leaf;
    },
    moveLeafToSide: (leaf: unknown) => leaf,
    rightSplit: { collapsed: false, collapse: () => {} },
  };
}

function fakeClient(
  Ctor: ClientModule["PluginHostClient"],
): PluginHostClientInstance {
  const send = async (command: string) => {
    if (command === "list_plugins" || command === "set_plugin_enabled") {
      return { ok: true, value: h.current };
    }
    return { ok: true, value: undefined };
  };
  return new Ctor({ send } as never);
}

function bindRuntime(client: PluginHostClientInstance): void {
  h.runtime = {
    workspace: fakeWorkspace(),
    app: { plugins: client, views: { get: () => undefined } },
  };
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe("startPluginBridge per-plugin diffing", () => {
  afterEach(() => {
    h.handlers.clear();
    h.applies.length = 0;
    h.disposals.length = 0;
    h.leaves.length = 0;
    h.createdLeaves.length = 0;
    h.current = [];
    h.runtime = null;
    vi.restoreAllMocks();
  });

  it("toggling one plugin leaves the other applied and its dock leaf untouched", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { startPluginBridge, PluginHostClient } = await loadModules();
    const client = fakeClient(PluginHostClient);
    bindRuntime(client);
    h.current = [plugin("p1", "v1"), plugin("p2", "v2")];

    const bridge = startPluginBridge(client, fakeContributionHost());
    await flush();

    expect(h.applies).toEqual(["p1", "p2"]);
    expect(h.createdLeaves).toEqual(["v1", "v2"]);

    // Toggle p2 off: fresh but equal p1 keeps its apply and its v1 leaf.
    h.current = [
      plugin("p1", "v1"),
      plugin("p2", "v2", { kind: "disabled" }),
    ];
    await client.setEnabled("p2", false);
    expect(h.applies).toEqual(["p1", "p2"]);
    expect(h.disposals).toEqual(["p2"]);
    expect(h.createdLeaves).toEqual(["v1", "v2"]);

    // Ribbon push bumps revision and reconciles, but changes no contributions.
    client.addRibbonItem({
      pluginId: "p1",
      icon: "plug",
      tooltip: "Run",
      commandId: "p1:hello",
    });
    expect(h.applies).toEqual(["p1", "p2"]);
    expect(h.createdLeaves).toEqual(["v1", "v2"]);

    // Toggle p2 back on: re-applies p2 only; v2 leaf is reused by viewId.
    h.current = [plugin("p1", "v1"), plugin("p2", "v2")];
    await client.setEnabled("p2", true);
    expect(h.applies).toEqual(["p1", "p2", "p2"]);
    expect(h.createdLeaves).toEqual(["v1", "v2"]);

    bridge.dispose();
    client.dispose();
  });

  it("opens a dock again only when its leaf is actually gone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { startPluginBridge, PluginHostClient } = await loadModules();
    const client = fakeClient(PluginHostClient);
    bindRuntime(client);
    h.current = [plugin("p1", "v1")];

    const bridge = startPluginBridge(client, fakeContributionHost());
    await flush();
    expect(h.createdLeaves).toEqual(["v1"]);

    h.leaves = h.leaves.filter((leaf) => leaf.viewType !== "v1");
    h.current = [plugin("p1", "v1", { kind: "disabled" })];
    await client.setEnabled("p1", false);
    h.current = [plugin("p1", "v1")];
    await client.setEnabled("p1", true);

    expect(h.createdLeaves).toEqual(["v1", "v1"]);
    bridge.dispose();
    client.dispose();
  });

  it("ignores duplicate dynamic registrations", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { startPluginBridge, PluginHostClient } = await loadModules();
    const client = fakeClient(PluginHostClient);
    bindRuntime(client);
    h.current = [plugin("p1", "v1")];

    const bridge = startPluginBridge(client, fakeContributionHost());
    await flush();
    expect(h.applies).toEqual(["p1"]);

    const handler = h.handlers.get("plugin://registry/view");
    expect(handler).toBeDefined();
    const payload = {
      pluginId: "p1",
      viewId: "dyn-view",
      title: "Dynamic",
      icon: "plug",
    } as never;
    handler!(payload);
    handler!(payload);

    expect(h.applies).toEqual(["p1", "p1"]);
    expect(h.createdLeaves).toEqual(["v1", "dyn-view"]);
    bridge.dispose();
    client.dispose();
  });
});
