import type { BasaltViewDescriptor } from "@workspace/app-api";
import { DisposableStore, type IDisposable } from "@workspace/utils/pure";
import { listen } from "@workspace/platform";
import { type CommandDeclaration, type CommandId } from "@workspace/commands/pure";
import { parsePluginPayload, pluginEventBus } from "../../features/plugins";
import type {
  PluginCommandRegistration,
  PluginEditorExtensionRegistration,
  PluginEventMessage,
  PluginInfo,
  PluginLeafRegistration,
  PluginModalPayload,
  PluginNoticePayload,
  PluginOpenLeafPayload,
  PluginPromptPayload,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
  PluginViewRegistration,
} from "../../features/plugins/types";
import type { PluginHostClient } from "../app/PluginHostClient";
import { getAppRuntime } from "../actions/appRuntimeRef";
import {
  createPluginIframeView,
  type PluginIframeWorkspaceLike,
} from "../components/PluginIframeLeaf";
import { createPluginLeafView } from "../components/PluginLeafHost";
import { createPluginDockView } from "../components/PluginViewHost";
import type { ContributionHost } from "../services/ContributionHost";
import { pluginOwner } from "../services/contributionHostInstance";

const {
  planPluginReconcile,
  sameCommandRegistration,
  sameEditorExtensionRegistration,
  sameLeafRegistration,
  sameRibbonRegistration,
  sameStatusBarRegistration,
  sameViewRegistration,
} = pluginEventBus.reconcile;

type PluginContributions =
  ReturnType<typeof planPluginReconcile>["apply"][number]["contributions"];
type DynamicContributions = Parameters<typeof planPluginReconcile>[2];
type ContributionDock = PluginContributions["docks"][number];
type ContributionLeaf = PluginContributions["leaves"][number];

const EMPTY_PLUGINS: PluginInfo[] = Object.freeze([]) as unknown as PluginInfo[];

export interface PluginBridgeUiHost {
  showNotice(payload: PluginNoticePayload & { pluginId?: string }): string | void;
  dismissNotices(pluginId?: string): void;
  showModal(payload: PluginModalPayload & { pluginId?: string }): void;
  closeModal(pluginId?: string): void;
  showPrompt(payload: PluginPromptPayload & { pluginId?: string }): void;
  closePrompt(pluginId?: string): void;
  reset(): void;
}

export interface PluginBridgeWorkspaceLike extends PluginIframeWorkspaceLike {
  getLeavesOfType(viewType: string): readonly unknown[];
  getLeaf(options: {
    viewType: string;
    state?: Record<string, unknown>;
    newTab?: boolean;
  }): unknown;
  moveLeafToSide(leaf: unknown, side: "left" | "right"): unknown;
  detachLeavesOfType?(viewType: string): void;
}

export interface PluginBridgeOptions {
  readonly workspace?: PluginBridgeWorkspaceLike | null;
  readonly views?: { get(type: string): { name?: string } | undefined };
  readonly uiHost?: PluginBridgeUiHost;
}

/** Structural `App` / `PluginHostClient` slice the bridge syncs through. */
export type PluginBridgeSource =
  | { plugins: PluginHostClient }
  | PluginHostClient;

const asPluginList = (value: unknown): PluginInfo[] =>
  Array.isArray(value) ? (value as PluginInfo[]) : EMPTY_PLUGINS;

const sameIdSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((id) => b.has(id));

function commandDeclarationFor(
  id: string,
  name: string,
  category: string,
  icon: string,
): CommandDeclaration {
  return {
    id: id as CommandId,
    name,
    category,
    icon,
    available: () => true,
    action: () => {},
  };
}

function dockView(pluginId: string, dock: ContributionDock): BasaltViewDescriptor {
  const { viewId, title } = dock;
  return {
    type: viewId,
    name: title,
    title,
    side: "right",
    glyph: "plug",
    pluginId,
    createView: () =>
      createPluginDockView({
        viewId,
        title,
        pluginId,
        eventBus: pluginEventBus,
        parsePayload: parsePluginPayload,
      }),
  };
}

function paneView(
  pluginId: string,
  leaf: ContributionLeaf,
  getWorkspace: () => PluginIframeWorkspaceLike | null | undefined,
): BasaltViewDescriptor {
  const { leafType, name, extensions, uiDir } = leaf;
  return {
    type: leafType,
    name,
    title: name,
    placement: "pane",
    extensions,
    pluginId,
    priority: "default",
    dataMode: "text",
    createView: () =>
      uiDir
        ? createPluginIframeView({
            leafType,
            pluginId,
            uiDir,
            eventBus: pluginEventBus,
            getWorkspace,
          })
        : createPluginLeafView({
            leafType,
            pluginId,
            eventBus: pluginEventBus,
            parsePayload: parsePluginPayload,
          }),
  };
}

function resolvePluginClient(
  source?: PluginBridgeSource | null,
): PluginHostClient | null {
  if (source) {
    return "registry" in source
      ? (source as PluginHostClient)
      : (source as { plugins: PluginHostClient }).plugins ?? null;
  }
  return getAppRuntime()?.app.plugins ?? null;
}

function openPluginDockView(
  workspace: PluginBridgeWorkspaceLike | null | undefined,
  viewId: string,
  title: string,
): void {
  if (!workspace || workspace.getLeavesOfType(viewId).length > 0) return;
  const wasCollapsed = workspace.rightSplit.collapsed;
  const leaf = workspace.getLeaf({ viewType: viewId, state: { title }, newTab: true });
  workspace.moveLeafToSide(leaf, "right");
  if (wasCollapsed) workspace.rightSplit.collapse();
}

function closePluginLeaves(
  workspace: PluginBridgeWorkspaceLike | null | undefined,
  contributions: PluginContributions | undefined,
): void {
  if (!workspace?.detachLeavesOfType || !contributions) return;
  const viewTypes = new Set<string>();
  for (const dock of contributions.docks) viewTypes.add(dock.viewId);
  for (const leaf of contributions.leaves) viewTypes.add(leaf.leafType);
  for (const viewType of viewTypes) workspace.detachLeavesOfType(viewType);
}

/**
 * Pure imperative plugin bridge owned by one vault runtime (ADR-049, ADR-0149,
 * ADR-0151). Registers native `BasaltView` dock/leaf/iframe hosts and
 * vault-scoped contributions, routes notice/modal/prompt IPC through the host
 * `PluginBridgeUiHost`, and closes open leaves and rolls back contributions on
 * plugin unload, disable, or crash.
 */
export function startPluginBridge(
  source: PluginBridgeSource | null,
  contributionHost: ContributionHost,
  options: PluginBridgeOptions = {},
): IDisposable {
  const client = resolvePluginClient(source);
  const store = new DisposableStore();
  const getWorkspace = (): PluginBridgeWorkspaceLike | null | undefined =>
    options.workspace !== undefined
      ? options.workspace
      : (getAppRuntime()?.workspace as PluginBridgeWorkspaceLike | undefined);
  const getViews = () => options.views ?? getAppRuntime()?.app.views;
  const uiHost = options.uiHost;

  let dynamic: DynamicContributions = { commands: [], views: [], leaves: [] };
  const applied = new Map<string, PluginContributions>();
  const registrations = new Map<string, IDisposable>();
  let tickTimer: number | null = null;
  let lastRevision = -1;
  let lastDynamicEpoch = -1;
  let dynamicEpoch = 0;
  let lastCleanupIds: Set<string> | null = null;
  let disposed = false;

  const currentPlugins = (): PluginInfo[] =>
    client ? asPluginList(client.plugins) : [];

  const isKnownInactivePlugin = (pluginId: string): boolean => {
    if (!pluginId) return false;
    const match = currentPlugins().find((plugin) => plugin.id === pluginId);
    return match !== undefined && match.status.kind !== "loaded";
  };

  const rollbackPlugin = (pluginId: string) => {
    const previous = applied.get(pluginId);
    registrations.get(pluginId)?.dispose();
    registrations.delete(pluginId);
    applied.delete(pluginId);
    dynamic = {
      commands: dynamic.commands.filter((c) => c.pluginId !== pluginId),
      views: dynamic.views.filter((v) => v.pluginId !== pluginId),
      leaves: dynamic.leaves.filter((l) => l.pluginId !== pluginId),
    };
    closePluginLeaves(getWorkspace(), previous);
    // WIT notice/modal/prompt IPC omits sender pluginId, so rolling back a
    // loaded plugin clears its plugin-sourced UI: notices, active modal, and
    // pending prompt.
    uiHost?.dismissNotices();
    uiHost?.closeModal();
    uiHost?.closePrompt();
  };

  const syncTickTimer = () => {
    const hasLoaded =
      !disposed && currentPlugins().some((p) => p.status.kind === "loaded");
    if (hasLoaded && tickTimer === null) {
      tickTimer = window.setInterval(() => pluginEventBus.emit("tick:second", ""), 1000);
    } else if (!hasLoaded && tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
  };

  const reconcile = () => {
    if (disposed) return;
    const revision = client?.revision ?? -1;
    if (revision === lastRevision && dynamicEpoch === lastDynamicEpoch) return;
    const plugins = currentPlugins();
    const plan = planPluginReconcile(applied, plugins, dynamic);

    for (const pluginId of plan.dispose) rollbackPlugin(pluginId);
    for (const { pluginId, contributions } of plan.apply) {
      try {
        const registration = contributionHost.apply(pluginOwner(pluginId), {
          commands: contributions.commands.map((c) =>
            commandDeclarationFor(c.id, c.name, c.category, c.icon),
          ),
          views: [
            ...contributions.docks.map((dock) => dockView(pluginId, dock)),
            ...contributions.leaves.map((leaf) => paneView(pluginId, leaf, getWorkspace)),
          ],
        });
        registrations.set(pluginId, registration);
        applied.set(pluginId, contributions);
      } catch (error) {
        console.error(`[plugins] contribution rejected for ${pluginId}`, error);
      }
    }

    const workspace = getWorkspace();
    for (const dock of plan.newDocks) {
      if (applied.has(dock.pluginId)) {
        openPluginDockView(workspace, dock.viewId, dock.title);
      }
    }

    const loadedIds = new Set(
      plugins.filter((p) => p.status.kind === "loaded").map((p) => p.id),
    );
    if (client && (lastCleanupIds === null || !sameIdSet(lastCleanupIds, loadedIds))) {
      lastCleanupIds = loadedIds;
      client.cleanupInactivePlugins(loadedIds);
    }
    syncTickTimer();
    lastRevision = client?.revision ?? -1;
    lastDynamicEpoch = dynamicEpoch;
  };

  const upsertDynamic = <T extends { pluginId: string }>(
    list: T[],
    payload: T,
    match: (entry: T) => boolean,
    same: (a: T, b: T) => boolean,
    applyList: (next: T[]) => void,
  ) => {
    if (disposed || isKnownInactivePlugin(payload.pluginId)) return;
    const existing = list.find(match);
    if (existing && same(existing, payload)) return;
    applyList([...list.filter((entry) => !match(entry)), payload]);
    dynamicEpoch += 1;
    reconcile();
  };

  store.add({
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const reg of registrations.values()) reg.dispose();
      registrations.clear();
      applied.clear();
      dynamic = { commands: [], views: [], leaves: [] };
      uiHost?.reset();
      if (tickTimer !== null) {
        window.clearInterval(tickTimer);
        tickTimer = null;
      }
    },
  });

  if (client) {
    store.add({ dispose: client.subscribe(reconcile) });
  }

  store.add(
    listen<PluginCommandRegistration>("plugin://registry/command", (p) =>
      upsertDynamic(
        dynamic.commands,
        p,
        (c) => c.commandId === p.commandId,
        sameCommandRegistration,
        (commands) => {
          dynamic = { ...dynamic, commands };
        },
      ),
    ),
  );
  store.add(
    listen<PluginViewRegistration>("plugin://registry/view", (p) =>
      upsertDynamic(
        dynamic.views,
        p,
        (v) => v.viewId === p.viewId,
        sameViewRegistration,
        (views) => {
          dynamic = { ...dynamic, views };
        },
      ),
    ),
  );
  store.add(
    listen<PluginLeafRegistration>("plugin://registry/leaf", (p) =>
      upsertDynamic(
        dynamic.leaves,
        p,
        (l) => l.leafType === p.leafType,
        sameLeafRegistration,
        (leaves) => {
          dynamic = { ...dynamic, leaves };
        },
      ),
    ),
  );
  store.add(
    listen<PluginRibbonRegistration>("plugin://registry/ribbon", (payload) => {
      if (disposed || !client || isKnownInactivePlugin(payload.pluginId)) return;
      const existing = client.registry.ribbonItems.find(
        (i) => i.pluginId === payload.pluginId && i.commandId === payload.commandId,
      );
      if (existing && sameRibbonRegistration(existing, payload)) return;
      client.addRibbonItem(payload);
    }),
  );
  store.add(
    listen<PluginStatusBarRegistration>("plugin://registry/status-bar", (payload) => {
      if (disposed || !client || isKnownInactivePlugin(payload.pluginId)) return;
      const existing = client.registry.statusBarItems[payload.pluginId];
      if (existing && sameStatusBarRegistration(existing, payload)) return;
      client.setStatusBarItem(payload);
    }),
  );
  store.add(
    listen<PluginModalPayload>("plugin://modal", (payload) => {
      if (!disposed) uiHost?.showModal(payload);
    }),
  );
  store.add(
    listen<PluginPromptPayload>("plugin://ui/prompt", (payload) => {
      if (!disposed) uiHost?.showPrompt(payload);
    }),
  );
  store.add(
    listen<PluginOpenLeafPayload>("plugin://ui/open-leaf", (payload) => {
      if (disposed) return;
      const view = getViews()?.get(payload.leafType);
      if (!view) {
        console.warn(`[plugins] open-leaf for unregistered leaf ${payload.leafType}`);
        return;
      }
      getWorkspace()?.getLeaf({
        viewType: payload.leafType,
        state: { title: view.name ?? payload.leafType },
        newTab: true,
      });
    }),
  );
  store.add(
    listen<PluginNoticePayload>("plugin://notice", (payload) => {
      if (!disposed) uiHost?.showNotice(payload);
    }),
  );
  store.add(
    listen<PluginEditorExtensionRegistration>("plugin://editor/extension", (payload) => {
      if (disposed || !client || isKnownInactivePlugin(payload.pluginId)) return;
      if (
        client.registry.editorExtensions.some((entry) =>
          sameEditorExtensionRegistration(entry, payload),
        )
      ) {
        return;
      }
      client.addEditorExtension(payload);
    }),
  );
  store.add(
    listen<PluginEventMessage>("plugin://event", (payload) => {
      if (!disposed) pluginEventBus.emitLocal(payload.name, payload.payload);
    }),
  );

  reconcile();
  if (client) void client.loadPlugins();
  return store;
}
