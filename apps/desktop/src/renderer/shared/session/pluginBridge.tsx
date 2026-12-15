import { resolveIcon } from "@workspace/ui/components/icons";
import { DisposableStore, type IDisposable } from "@workspace/utils";
import { listen } from "@workspace/platform";
import { type CommandDeclaration, type CommandId } from "@workspace/commands";
import {
  type ViewDescriptor,
  type ViewProps,
} from "@workspace/views";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { PluginViewHost } from "../../features/plugins/components/PluginViewHost";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { pluginEventBus } from "../../features/plugins/lib/pluginEventBus";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import { usePluginsStore } from "../../features/plugins/store";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the defining plugins module only; the barrel re-exports dialogs and hosts that must stay out of the boot graph
import {
  planPluginReconcile,
  sameCommandRegistration,
  sameEditorExtensionRegistration,
  sameLeafRegistration,
  sameRibbonRegistration,
  sameStatusBarRegistration,
  sameViewRegistration,
  type ContributionDock,
  type ContributionLeaf,
  type DynamicContributions,
  type PluginContributions,
} from "../../features/plugins/lib/reconcile";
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

function openPluginDockView(viewId: string, title: string): void {
  const workspace = getAppRuntime()?.workspace;
  if (!workspace) return;
  // Reuse the existing leaf for this viewId; only newly-appeared docks open.
  if (workspace.getLeavesOfType(viewId).length > 0) return;
  const wasCollapsed = workspace.rightSplit.collapsed;
  const leaf = workspace.getLeaf({
    viewType: viewId,
    state: { title },
    newTab: true,
  });
  workspace.moveLeafToSide(leaf, "right");
  if (wasCollapsed) workspace.rightSplit.collapse();
}
import { PluginIframeLeaf } from "../components/PluginIframeLeaf";
import { PluginLeafHost } from "../components/PluginLeafHost";
import {
  contributionHost,
  pluginOwner,
} from "../services/contributionHostInstance";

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

function dockView(pluginId: string, dock: ContributionDock): ViewDescriptor {
  const { viewId, title } = dock;
  return {
    type: viewId,
    name: title,
    side: "right",
    icon: resolveIcon("plug")!,
    component: () => (
      <PluginViewHost viewId={viewId} title={title} pluginId={pluginId} />
    ),
  };
}

function paneView(pluginId: string, leaf: ContributionLeaf): ViewDescriptor {
  const { leafType, name, extensions, uiDir } = leaf;
  return {
    type: leafType,
    name,
    placement: "pane",
    extensions,
    pluginId,
    priority: "default",
    dataMode: "text",
    component: ((props: ViewProps) =>
      props.tab && props.paneId ? (
        uiDir ? (
          <PluginIframeLeaf
            leafType={leafType}
            pluginId={pluginId}
            uiDir={uiDir}
            tab={props.tab}
            paneId={props.paneId}
          />
        ) : (
          <PluginLeafHost
            leafType={leafType}
            pluginId={pluginId}
            tab={props.tab}
            paneId={props.paneId}
          />
        )
      ) : null) as never,
  };
}

const EMPTY_PLUGINS: PluginInfo[] = [];

function asPluginList(value: unknown): PluginInfo[] {
  return Array.isArray(value) ? (value as PluginInfo[]) : EMPTY_PLUGINS;
}

function sameIdSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

/** Structural `App` / `PluginHostClient` slice the bridge syncs through. */
export type PluginBridgeSource =
  | { plugins: PluginHostClient }
  | PluginHostClient;

function resolvePluginClient(
  source?: PluginBridgeSource | null,
): PluginHostClient | null {
  if (source) {
    if ("registry" in source) return source as PluginHostClient;
    return (source as { plugins: PluginHostClient }).plugins ?? null;
  }
  return getAppRuntime()?.app.plugins ?? null;
}

/**
 * Bridges plugin-host events into hub and store state. `App.plugins` holds
 * the canonical registry snapshot; ribbon/status/extension pushes land there,
 * and only ephemeral notices/modals/prompts land in `usePluginsStore`.
 * Reconciliation keys off the client revision counter (plus a dynamic epoch)
 * and diffs per plugin: unchanged plugins keep their registration and dock
 * leaf, only new/changed plugins re-apply, only new docks open.
 */
export function startPluginBridge(source?: PluginBridgeSource | null): IDisposable {
  const client = resolvePluginClient(source);
  const store = new DisposableStore();
  let dynamic: DynamicContributions = {
    commands: [],
    views: [],
    leaves: [],
  };
  const applied = new Map<string, PluginContributions>();
  const registrations = new Map<string, IDisposable>();
  let tickTimer: number | null = null;
  let lastRevision = -1;
  let lastDynamicEpoch = -1;
  let dynamicEpoch = 0;
  let lastCleanupIds: Set<string> | null = null;

  const currentPlugins = (): PluginInfo[] =>
    client ? asPluginList(client.plugins) : [];

  const disposeRegistrations = () => {
    for (const reg of registrations.values()) {
      reg.dispose();
    }
    registrations.clear();
  };

  const syncTickTimer = () => {
    const hasLoadedPlugins = currentPlugins().some(
      (p) => p.status.kind === "loaded",
    );
    if (hasLoadedPlugins && tickTimer === null) {
      tickTimer = window.setInterval(() => {
        pluginEventBus.emit("tick:second", "");
      }, 1000);
    } else if (!hasLoadedPlugins && tickTimer !== null) {
      window.clearInterval(tickTimer);
      tickTimer = null;
    }
  };

  const reconcileContributions = () => {
    const revision = client?.revision ?? -1;
    if (revision === lastRevision && dynamicEpoch === lastDynamicEpoch) return;
    const plugins = currentPlugins();
    const plan = planPluginReconcile(applied, plugins, dynamic);

    for (const pluginId of plan.dispose) {
      registrations.get(pluginId)?.dispose();
      registrations.delete(pluginId);
      applied.delete(pluginId);
    }
    for (const entry of plan.apply) {
      const { pluginId, contributions } = entry;
      try {
        const registration = contributionHost.apply(pluginOwner(pluginId), {
          commands: contributions.commands.map((command) =>
            commandDeclarationFor(
              command.id,
              command.name,
              command.category,
              command.icon,
            ),
          ),
          views: [
            ...contributions.docks.map((dock) => dockView(pluginId, dock)),
            ...contributions.leaves.map((leaf) => paneView(pluginId, leaf)),
          ],
        });
        registrations.set(pluginId, registration);
        applied.set(pluginId, contributions);
      } catch (error) {
        // Keep the previous applied state so the next change retries.
        console.error(
          `[plugins] contribution rejected for ${pluginId}`,
          error,
        );
      }
    }
    for (const dock of plan.newDocks) {
      if (applied.has(dock.pluginId)) {
        openPluginDockView(dock.viewId, dock.title);
      }
    }

    const loadedIds = new Set(
      plugins
        .filter((plugin) => plugin.status.kind === "loaded")
        .map((plugin) => plugin.id),
    );
    if (
      client &&
      (lastCleanupIds === null || !sameIdSet(lastCleanupIds, loadedIds))
    ) {
      lastCleanupIds = loadedIds;
      client.cleanupInactivePlugins(loadedIds);
    }
    syncTickTimer();
    lastRevision = client?.revision ?? -1;
    lastDynamicEpoch = dynamicEpoch;
  };

  store.add({
    dispose: () => {
      disposeRegistrations();
      if (tickTimer !== null) {
        window.clearInterval(tickTimer);
        tickTimer = null;
      }
    },
  });

  if (client) {
    store.add({
      dispose: client.subscribe(() => {
        reconcileContributions();
      }),
    });
  }

  store.add(
    listen<PluginCommandRegistration>(
      "plugin://registry/command",
      (payload) => {
        const existing = dynamic.commands.find(
          (command) => command.commandId === payload.commandId,
        );
        if (existing && sameCommandRegistration(existing, payload)) return;
        dynamic = {
          ...dynamic,
          commands: [
            ...dynamic.commands.filter(
              (command) => command.commandId !== payload.commandId,
            ),
            payload,
          ],
        };
        dynamicEpoch += 1;
        reconcileContributions();
      },
    ),
  );

  store.add(
    listen<PluginViewRegistration>("plugin://registry/view", (payload) => {
      const existing = dynamic.views.find(
        (view) => view.viewId === payload.viewId,
      );
      if (existing && sameViewRegistration(existing, payload)) return;
      dynamic = {
        ...dynamic,
        views: [
          ...dynamic.views.filter((view) => view.viewId !== payload.viewId),
          payload,
        ],
      };
      dynamicEpoch += 1;
      reconcileContributions();
    }),
  );

  store.add(
    listen<PluginLeafRegistration>("plugin://registry/leaf", (payload) => {
      const existing = dynamic.leaves.find(
        (leaf) => leaf.leafType === payload.leafType,
      );
      if (existing && sameLeafRegistration(existing, payload)) return;
      dynamic = {
        ...dynamic,
        leaves: [
          ...dynamic.leaves.filter(
            (leaf) => leaf.leafType !== payload.leafType,
          ),
          payload,
        ],
      };
      dynamicEpoch += 1;
      reconcileContributions();
    }),
  );

  store.add(
    listen<PluginRibbonRegistration>("plugin://registry/ribbon", (payload) => {
      if (!client) return;
      const existing = client.registry.ribbonItems.find(
        (item) =>
          item.pluginId === payload.pluginId &&
          item.commandId === payload.commandId,
      );
      if (existing && sameRibbonRegistration(existing, payload)) return;
      client.addRibbonItem(payload);
    }),
  );

  store.add(
    listen<PluginStatusBarRegistration>(
      "plugin://registry/status-bar",
      (payload) => {
        if (!client) return;
        const existing = client.registry.statusBarItems[payload.pluginId];
        if (existing && sameStatusBarRegistration(existing, payload)) return;
        client.setStatusBarItem(payload);
      },
    ),
  );

  store.add(
    listen<PluginModalPayload>("plugin://modal", (payload) => {
      usePluginsStore.getState().openModal(payload);
    }),
  );

  store.add(
    listen<PluginPromptPayload>("plugin://ui/prompt", (payload) => {
      usePluginsStore.getState().openPrompt(payload);
    }),
  );

  store.add(
    listen<PluginOpenLeafPayload>("plugin://ui/open-leaf", (payload) => {
      const leafType = payload.leafType;
      const runtime = getAppRuntime();
      const view = runtime?.app.views.get(leafType);
      if (!view) {
        console.warn(`[plugins] open-leaf for unregistered leaf ${leafType}`);
        return;
      }
      runtime?.workspace.getLeaf({
        viewType: leafType,
        state: { title: view.name ?? leafType },
        newTab: true,
      });
    }),
  );

  store.add(
    listen<PluginNoticePayload>("plugin://notice", (payload) => {
      usePluginsStore.getState().addNotice(payload.message, payload.timeoutMs);
    }),
  );

  store.add(
    listen<PluginEditorExtensionRegistration>(
      "plugin://editor/extension",
      (payload) => {
        if (!client) return;
        if (
          client.registry.editorExtensions.some((entry) =>
            sameEditorExtensionRegistration(entry, payload),
          )
        ) {
          return;
        }
        client.addEditorExtension(payload);
      },
    ),
  );

  store.add(
    listen<PluginEventMessage>("plugin://event", (payload) => {
      pluginEventBus.emitLocal(payload.name, payload.payload);
    }),
  );

  reconcileContributions();
  if (client) {
    void client.loadPlugins();
  }

  return store;
}
