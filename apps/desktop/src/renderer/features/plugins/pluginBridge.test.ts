/**
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BasaltViewDescriptor } from "@workspace/app-api";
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
  appliedDescriptors: [] as BasaltViewDescriptor[],
  leaves: [] as Array<{ viewType: string }>,
  createdLeaves: [] as string[],
  detachedTypes: [] as string[],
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
  expectSuccess: (outcome: { ok: boolean; value?: unknown; error?: { message: string } }) => {
    if (!outcome.ok) throw new Error(outcome.error?.message ?? "error");
    return outcome.value;
  },
  convertFileSrc: (filePath: string) => `asset://localhost/${encodeURIComponent(filePath)}`,
}));

vi.mock("./lib/api", () => ({
  pluginPromptResult: async () => undefined,
  dispatchPluginEvent: async () => undefined,
}));

vi.mock("../../shared/services/contributionHostInstance", () => ({
  pluginOwner: (id: string) => ({ id, kind: "plugin" as const }),
}));

vi.mock("../../shared/actions/appRuntimeRef", () => ({
  getAppRuntime: () => h.runtime,
}));

function fakeContributionHost() {
  return {
    apply: (owner: { id: string }, contributions: { views?: BasaltViewDescriptor[] }) => {
      h.applies.push(owner.id);
      if (contributions.views) {
        h.appliedDescriptors.push(...contributions.views);
      }
      return {
        dispose: () => {
          h.disposals.push(owner.id);
        },
      };
    },
  } as never;
}

function fakeUiHost() {
  const calls: string[] = [];
  return {
    calls,
    showNotice: (p: { message: string }) => {
      calls.push(`notice:${p.message}`);
      return "n-1";
    },
    dismissNotices: (pluginId?: string) => {
      calls.push(`dismissNotices:${pluginId ?? "*"}`);
    },
    showModal: (p: { title: string }) => {
      calls.push(`modal:${p.title}`);
    },
    closeModal: (pluginId?: string) => {
      calls.push(`closeModal:${pluginId ?? "*"}`);
    },
    showPrompt: (p: { id: number; title: string }) => {
      calls.push(`prompt:${p.id}:${p.title}`);
    },
    closePrompt: (pluginId?: string) => {
      calls.push(`closePrompt:${pluginId ?? "*"}`);
    },
    reset: () => {
      calls.push("reset");
    },
  };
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
  leaves: PluginInfo["leaves"] = [],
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
    leaves,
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
    detachLeavesOfType: (viewType: string) => {
      h.detachedTypes.push(viewType);
      h.leaves = h.leaves.filter((leaf) => leaf.viewType !== viewType);
    },
    leftSplit: { collapsed: false, collapse: () => {}, expand: () => {} },
    rightSplit: { collapsed: false, collapse: () => {}, expand: () => {} },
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

describe("startPluginBridge per-plugin diffing, native views, and rollback", () => {
  afterEach(() => {
    h.handlers.clear();
    h.applies.length = 0;
    h.disposals.length = 0;
    h.appliedDescriptors.length = 0;
    h.leaves.length = 0;
    h.createdLeaves.length = 0;
    h.detachedTypes.length = 0;
    h.current = [];
    h.runtime = null;
    vi.restoreAllMocks();
  });

  it("registers native BasaltView descriptors (no React component) for dock, leaf, and iframe views", async () => {
    const { startPluginBridge, PluginHostClient } = await loadModules();
    const client = fakeClient(PluginHostClient);
    bindRuntime(client);
    h.current = [
      plugin("p1", "dock-1", { kind: "loaded" }, [
        { leaf_type: "leaf-json", name: "JSON", extensions: [".jsonx"], icon: "file", ui_dir: null },
        { leaf_type: "leaf-ui", name: "UI", extensions: [".pui"], icon: "layout", ui_dir: "/plugins/p1/ui" },
      ]),
    ];

    const bridge = startPluginBridge(client, fakeContributionHost());
    await flush();

    expect(h.appliedDescriptors).toHaveLength(3);
    for (const descriptor of h.appliedDescriptors) {
      expect(typeof descriptor.createView).toBe("function");
      expect("component" in descriptor).toBe(false);
      expect(descriptor.pluginId).toBe("p1");
    }

    bridge.dispose();
    client.dispose();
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

    h.current = [
      plugin("p1", "v1"),
      plugin("p2", "v2", { kind: "disabled" }),
    ];
    await client.setEnabled("p2", false);
    expect(h.applies).toEqual(["p1", "p2"]);
    expect(h.disposals).toEqual(["p2"]);
    expect(h.detachedTypes).toEqual(["v2"]);
    expect(h.createdLeaves).toEqual(["v1", "v2"]);

    client.addRibbonItem({
      pluginId: "p1",
      icon: "plug",
      tooltip: "Run",
      commandId: "p1:hello",
    });
    expect(h.applies).toEqual(["p1", "p2"]);
    expect(h.createdLeaves).toEqual(["v1", "v2"]);

    h.current = [plugin("p1", "v1"), plugin("p2", "v2")];
    await client.setEnabled("p2", true);
    expect(h.applies).toEqual(["p1", "p2", "p2"]);
    expect(h.createdLeaves).toEqual(["v1", "v2", "v2"]);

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

  it("ignores duplicate dynamic registrations and late pushes from crashed plugins", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { startPluginBridge, PluginHostClient } = await loadModules();
    const client = fakeClient(PluginHostClient);
    const uiHost = fakeUiHost();
    bindRuntime(client);
    h.current = [plugin("p1", "v1")];

    const bridge = startPluginBridge(client, fakeContributionHost(), { uiHost });
    await flush();
    expect(h.applies).toEqual(["p1"]);

    const viewHandler = h.handlers.get("plugin://registry/view");
    const extHandler = h.handlers.get("plugin://editor/extension");
    expect(viewHandler).toBeDefined();
    const payload = {
      pluginId: "p1",
      viewId: "dyn-view",
      title: "Dynamic",
      icon: "plug",
    } as never;
    viewHandler!(payload);
    viewHandler!(payload);

    expect(h.applies).toEqual(["p1", "p1"]);
    expect(h.createdLeaves).toEqual(["v1", "dyn-view"]);

    extHandler!({
      pluginId: "p1",
      specKind: "keymap",
      jsonPayload: "{}",
    } as never);
    expect(client.editorExtensions).toHaveLength(1);

    h.current = [plugin("p1", "v1", { kind: "failed", reason: "wasm trap" })];
    await client.loadPlugins();

    expect(h.disposals).toEqual(["p1"]);
    expect(h.detachedTypes).toContain("v1");
    expect(h.detachedTypes).toContain("dyn-view");
    expect(client.editorExtensions).toEqual([]);
    expect(uiHost.calls).toContain("dismissNotices:*");
    expect(uiHost.calls).toContain("closeModal:*");
    expect(uiHost.calls).toContain("closePrompt:*");

    viewHandler!(payload);
    extHandler!({
      pluginId: "p1",
      specKind: "keymap",
      jsonPayload: "{}",
    } as never);
    expect(h.applies).toEqual(["p1", "p1"]);
    expect(client.editorExtensions).toEqual([]);

    bridge.dispose();
    client.dispose();
  });

  it("keeps WIT plugin-facing contract and endpoint payload shapes compatible", async () => {
    const witPath = path.resolve(
      import.meta.dirname,
      "../../../../../plugins/sdk/wit/plugin.wit",
    );
    const wit = readFileSync(witPath, "utf8");
    expect(wit).toContain("package basalt:plugin@0.2.0;");
    expect(wit).toContain("register-view:");
    expect(wit).toContain("register-leaf:");
    expect(wit).toContain("register-command:");
    expect(wit).toContain("open-leaf:");
    expect(wit).toContain("prompt:");
    expect(wit).toContain("show-notice:");
    expect(wit).toContain("show-modal:");
    expect(wit).toContain("register-extension:");

    const { PluginHostClient } = await loadModules();
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    const client = new PluginHostClient({
      send: async (cmd: string, args?: Record<string, unknown>) => {
        calls.push({ cmd, args });
        return { ok: true, value: cmd === "list_plugins" ? [] : undefined };
      },
    } as never);

    await client.list();
    await client.runCommand("p1:hello");
    await client.dispatchEvent("p1:ready", '{"ok":true}');
    await client.promptResult(7, "answer");
    expect(calls).toEqual([
      { cmd: "list_plugins", args: undefined },
      { cmd: "run_plugin_command", args: { command_id: "p1:hello" } },
      { cmd: "dispatch_plugin_event", args: { event: "p1:ready", payload: '{"ok":true}' } },
      { cmd: "plugin_ui_prompt_result", args: { prompt_id: 7, value: "answer" } },
    ]);
    client.dispose();
  });
});
