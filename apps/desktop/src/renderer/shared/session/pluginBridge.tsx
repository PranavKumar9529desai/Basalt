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
import type {
  PluginCommandRegistration,
  PluginEditorExtensionRegistration,
  PluginEventMessage,
  PluginLeafRegistration,
  PluginModalPayload,
  PluginNoticePayload,
  PluginOpenLeafPayload,
  PluginPromptPayload,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
  PluginViewRegistration,
} from "../../features/plugins/types";
import { getAppRuntime } from "../actions/appRuntimeRef";

function openPluginDockView(viewId: string, title: string): void {
  const workspace = getAppRuntime()?.workspace;
  if (!workspace) return;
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

interface DynamicContributions {
  commands: PluginCommandRegistration[];
  views: PluginViewRegistration[];
  leaves: PluginLeafRegistration[];
}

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

function dockView(registration: PluginViewRegistration): ViewDescriptor {
  const { pluginId, viewId, title } = registration;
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

function paneView(registration: PluginLeafRegistration): ViewDescriptor {
  const { pluginId, leafType, name, extensions, uiDir } = registration;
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

export function startPluginBridge(): IDisposable {
  const store = new DisposableStore();
  let dynamic: DynamicContributions = {
    commands: [],
    views: [],
    leaves: [],
  };
  let activeRegistrations: IDisposable[] = [];
  let tickTimer: number | null = null;

  const disposeRegistrations = () => {
    for (const reg of activeRegistrations) {
      reg.dispose();
    }
    activeRegistrations = [];
  };

  const syncTickTimer = () => {
    const hasLoadedPlugins = usePluginsStore
      .getState()
      .plugins.some((p) => p.status.kind === "loaded");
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
    disposeRegistrations();
    const { plugins, cleanupInactivePlugins } = usePluginsStore.getState();

    activeRegistrations = plugins.map((plugin) => {
      if (plugin.status.kind !== "loaded") return { dispose: () => {} };

      const commands: CommandDeclaration[] = [
        ...plugin.commands.map((command) =>
          commandDeclarationFor(
            command.command_id,
            `${plugin.name}: ${command.title || (command.command_id.split(":").pop() ?? command.command_id)}`,
            plugin.name,
            command.icon,
          ),
        ),
        ...dynamic.commands
          .filter((command) => command.pluginId === plugin.id)
          .map((command) =>
            commandDeclarationFor(
              command.commandId,
              command.title,
              command.pluginId || "Plugins",
              command.icon,
            ),
          ),
      ];
      const dockRegistrations = [
        ...plugin.views.map((view) => ({
          pluginId: plugin.id,
          viewId: view.view_id,
          title: view.title,
          icon: view.icon,
        })),
        ...dynamic.views.filter((view) => view.pluginId === plugin.id),
      ];
      const leafRegistrations = [
        ...(plugin.leaves ?? []).map((leaf) => ({
          pluginId: plugin.id,
          leafType: leaf.leaf_type,
          name: leaf.name,
          extensions: leaf.extensions,
          icon: leaf.icon,
          uiDir: leaf.ui_dir,
        })),
        ...dynamic.leaves.filter((leaf) => leaf.pluginId === plugin.id),
      ];

      try {
        const registration = contributionHost.apply(pluginOwner(plugin.id), {
          commands,
          views: [
            ...dockRegistrations.map(dockView),
            ...leafRegistrations.map(paneView),
          ],
        });
        for (const dock of dockRegistrations) {
          openPluginDockView(dock.viewId, dock.title);
        }
        return registration;
      } catch (error) {
        console.error(
          `[plugins] contribution rejected for ${plugin.id}`,
          error,
        );
        return { dispose: () => {} };
      }
    });

    cleanupInactivePlugins(
      new Set(
        plugins
          .filter((plugin) => plugin.status.kind === "loaded")
          .map((plugin) => plugin.id),
      ),
    );
    syncTickTimer();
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

  let prevPlugins = usePluginsStore.getState().plugins;
  store.add({
    dispose: usePluginsStore.subscribe((state) => {
      if (state.plugins === prevPlugins) return;
      prevPlugins = state.plugins;
      reconcileContributions();
    }),
  });

  store.add(
    listen<PluginCommandRegistration>(
      "plugin://registry/command",
      (payload) => {
        dynamic = {
          ...dynamic,
          commands: [
            ...dynamic.commands.filter(
              (command) => command.commandId !== payload.commandId,
            ),
            payload,
          ],
        };
        reconcileContributions();
      },
    ),
  );

  store.add(
    listen<PluginViewRegistration>("plugin://registry/view", (payload) => {
      dynamic = {
        ...dynamic,
        views: [
          ...dynamic.views.filter((view) => view.viewId !== payload.viewId),
          payload,
        ],
      };
      reconcileContributions();
    }),
  );

  store.add(
    listen<PluginLeafRegistration>("plugin://registry/leaf", (payload) => {
      dynamic = {
        ...dynamic,
        leaves: [
          ...dynamic.leaves.filter(
            (leaf) => leaf.leafType !== payload.leafType,
          ),
          payload,
        ],
      };
      reconcileContributions();
    }),
  );

  store.add(
    listen<PluginRibbonRegistration>("plugin://registry/ribbon", (payload) => {
      usePluginsStore.getState().addRibbonItem(payload);
    }),
  );

  store.add(
    listen<PluginStatusBarRegistration>(
      "plugin://registry/status-bar",
      (payload) => {
        usePluginsStore.getState().setStatusBarItem(payload);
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
        usePluginsStore.getState().addEditorExtension(payload);
      },
    ),
  );

  store.add(
    listen<PluginEventMessage>("plugin://event", (payload) => {
      pluginEventBus.emitLocal(payload.name, payload.payload);
    }),
  );

  reconcileContributions();
  void usePluginsStore.getState().loadPlugins();

  return store;
}
