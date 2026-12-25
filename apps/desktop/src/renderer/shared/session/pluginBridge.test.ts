// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandService, type CommandDeclarationServices } from "@workspace/commands/pure";
import { KeybindingService } from "@workspace/keybindings/pure";
import type { PluginInfo } from "../../features/plugins/types";
import { PluginHostClient } from "../app/PluginHostClient";
import { ViewRegistry } from "../app/ViewRegistry";
import { ContributionHost } from "../services/ContributionHost";
import { startPluginBridge, type PluginBridgeUiHost } from "./pluginBridge";

const h = vi.hoisted(() => ({
  handlers: new Map<string, (payload: never) => void>(),
  current: [] as PluginInfo[],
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

function makePlugin(id: string, dockId: string, status: PluginInfo["status"] = { kind: "loaded" }): PluginInfo {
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

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe("startPluginBridge vault-scoped registries and UI routing", () => {
  afterEach(() => {
    h.handlers.clear();
    h.current = [];
    vi.restoreAllMocks();
  });

  it("routes notice, modal, prompt, and open-leaf through host services and unregisters vault-scoped contributions on dispose", async () => {
    const calls: string[] = [];
    const createdLeaves: string[] = [];
    const uiHost: PluginBridgeUiHost = {
      showNotice: (p) => {
        calls.push(`notice:${p.message}`);
        return "n-1";
      },
      dismissNotices: (pluginId) => {
        calls.push(`dismissNotices:${pluginId ?? "*"}`);
      },
      showModal: (p) => {
        calls.push(`modal:${p.title}`);
      },
      closeModal: (pluginId) => {
        calls.push(`closeModal:${pluginId ?? "*"}`);
      },
      showPrompt: (p) => {
        calls.push(`prompt:${p.id}:${p.title}`);
      },
      closePrompt: (pluginId) => {
        calls.push(`closePrompt:${pluginId ?? "*"}`);
      },
      reset: () => {
        calls.push("reset");
      },
    };
    const commands = new CommandService();
    const keybindings = new KeybindingService({ commands });
    const views = new ViewRegistry();
    const cmdServices: CommandDeclarationServices = {
      service: commands,
      keybindings: {
        register(binding) {
          keybindings.register(binding);
          return { dispose: () => keybindings.unregister(binding.key) };
        },
      },
    };
    const contributionHost = new ContributionHost({
      commands: cmdServices,
      views,
      runPluginCommand: () => {},
    });
    const workspace = {
      leaves: [] as Array<{ viewType: string }>,
      getLeavesOfType(viewType: string) {
        return this.leaves.filter((leaf) => leaf.viewType === viewType);
      },
      getLeaf(options: { viewType: string }) {
        createdLeaves.push(options.viewType);
        const leaf = { viewType: options.viewType };
        this.leaves.push(leaf);
        return leaf;
      },
      moveLeafToSide: (leaf: unknown) => leaf,
      detachLeavesOfType(viewType: string) {
        this.leaves = this.leaves.filter((leaf) => leaf.viewType !== viewType);
      },
      leftSplit: { collapsed: false, collapse: () => {}, expand: () => {} },
      rightSplit: { collapsed: false, collapse: () => {}, expand: () => {} },
    };
    const client = new PluginHostClient({
      send: async (cmd: string) => ({
        ok: true,
        value: cmd === "list_plugins" || cmd === "set_plugin_enabled" ? h.current : undefined,
      }),
    } as never);

    h.current = [makePlugin("p1", "v1")];
    const bridge = startPluginBridge(client, contributionHost, { workspace, views, uiHost });
    await flush();

    expect(commands.hasCommand("p1:hello")).toBe(true);
    expect(views.isNative("v1")).toBe(true);

    h.handlers.get("plugin://notice")?.({ message: "hi", timeoutMs: 1000 } as never);
    h.handlers.get("plugin://modal")?.({ title: "T", body: "B" } as never);
    h.handlers.get("plugin://ui/prompt")?.({ id: 9, title: "Q" } as never);
    h.handlers.get("plugin://ui/open-leaf")?.({ leafType: "v1" } as never);

    expect(calls).toEqual(["notice:hi", "modal:T", "prompt:9:Q"]);
    expect(createdLeaves).toEqual(["v1", "v1"]);

    bridge.dispose();
    contributionHost.dispose();
    expect(commands.hasCommand("p1:hello")).toBe(false);
    expect(views.has("v1")).toBe(false);
    expect(calls).toContain("reset");
    client.dispose();
  });
});
