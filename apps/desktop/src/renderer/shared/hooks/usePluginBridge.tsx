import { resolveIcon } from "@workspace/ui/components/icons";
import { DisposableStore } from "@workspace/utils";
import { listen } from "@workspace/platform";
import {
  type CommandDeclaration,
  type CommandId,
} from "@workspace/commands";
import {
  viewRegistry,
  type ViewDescriptor,
  type ViewProps,
} from "@workspace/views";
import { useEffect, useState } from "react";

import {
  PluginViewHost,
  usePluginsStore,
  type PluginCommandRegistration,
  type PluginEditorExtensionRegistration,
  type PluginEventMessage,
  type PluginLeafRegistration,
  type PluginModalPayload,
  type PluginNoticePayload,
  type PluginOpenLeafPayload,
  type PluginPromptPayload,
  type PluginRibbonRegistration,
  type PluginStatusBarRegistration,
  type PluginViewRegistration,
  pluginEventBus,
} from "../../features/plugins";
import { useTabsStore } from "../../features/tabs";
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

const EMPTY_DYNAMIC: DynamicContributions = {
  commands: [],
  views: [],
  leaves: [],
};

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

export function usePluginBridge(): void {
  const plugins = usePluginsStore((s) => s.plugins);
  const loadPlugins = usePluginsStore((s) => s.loadPlugins);
  const addNotice = usePluginsStore((s) => s.addNotice);
  const addRibbonItem = usePluginsStore((s) => s.addRibbonItem);
  const setStatusBarItem = usePluginsStore((s) => s.setStatusBarItem);
  const addEditorExtension = usePluginsStore((s) => s.addEditorExtension);
  const openModal = usePluginsStore((s) => s.openModal);
  const openPrompt = usePluginsStore((s) => s.openPrompt);
  const cleanupInactivePlugins = usePluginsStore(
    (s) => s.cleanupInactivePlugins,
  );
  const dockOpenView = useTabsStore((s) => s.dockOpenView);
  const openView = useTabsStore((s) => s.openView);
  const [dynamic, setDynamic] = useState<DynamicContributions>(EMPTY_DYNAMIC);

  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  useEffect(() => {
    const registrations = plugins.map((plugin) => {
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
          dockOpenView("right", dock.viewId, { expand: false });
        }
        return registration;
      } catch (error) {
        console.error(`[plugins] contribution rejected for ${plugin.id}`, error);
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

    return () => {
      for (const registration of registrations) registration.dispose();
    };
  }, [plugins, dynamic, dockOpenView, cleanupInactivePlugins]);

  useEffect(() => {
    const store = new DisposableStore();

    store.add(
      listen<PluginCommandRegistration>(
        "plugin://registry/command",
        (payload) => {
          setDynamic((previous) => ({
            ...previous,
            commands: [
              ...previous.commands.filter(
                (command) => command.commandId !== payload.commandId,
              ),
              payload,
            ],
          }));
        },
      ),
    );

    store.add(
      listen<PluginViewRegistration>("plugin://registry/view", (payload) => {
        setDynamic((previous) => ({
          ...previous,
          views: [
            ...previous.views.filter((view) => view.viewId !== payload.viewId),
            payload,
          ],
        }));
      }),
    );

    store.add(
      listen<PluginLeafRegistration>("plugin://registry/leaf", (payload) => {
        setDynamic((previous) => ({
          ...previous,
          leaves: [
            ...previous.leaves.filter(
              (leaf) => leaf.leafType !== payload.leafType,
            ),
            payload,
          ],
        }));
      }),
    );

    store.add(
      listen<PluginRibbonRegistration>("plugin://registry/ribbon", (payload) => {
        addRibbonItem(payload);
      }),
    );

    store.add(
      listen<PluginStatusBarRegistration>(
        "plugin://registry/status-bar",
        (payload) => {
          setStatusBarItem(payload);
        },
      ),
    );

    store.add(
      listen<PluginModalPayload>("plugin://modal", (payload) => {
        openModal(payload);
      }),
    );

    store.add(
      listen<PluginPromptPayload>("plugin://ui/prompt", (payload) => {
        openPrompt(payload);
      }),
    );

    store.add(
      listen<PluginOpenLeafPayload>("plugin://ui/open-leaf", (payload) => {
        const leafType = payload.leafType;
        if (!viewRegistry.get(leafType)) {
          console.warn(`[plugins] open-leaf for unregistered leaf ${leafType}`);
          return;
        }
        openView(leafType, {
          title: viewRegistry.get(leafType)?.name ?? leafType,
        });
      }),
    );

    store.add(
      listen<PluginNoticePayload>("plugin://notice", (payload) => {
        addNotice(payload.message, payload.timeoutMs);
      }),
    );

    store.add(
      listen<PluginEditorExtensionRegistration>(
        "plugin://editor/extension",
        (payload) => {
          addEditorExtension(payload);
        },
      ),
    );

    store.add(
      listen<PluginEventMessage>("plugin://event", (payload) => {
        pluginEventBus.emitLocal(payload.name, payload.payload);
      }),
    );

    return () => store.dispose();
  }, [
    addNotice,
    addRibbonItem,
    setStatusBarItem,
    addEditorExtension,
    openModal,
    openPrompt,
    openView,
  ]);

  const hasLoadedPlugins = plugins.some((p) => p.status.kind === "loaded");
  useEffect(() => {
    if (!hasLoadedPlugins) return;

    const timer = window.setInterval(() => {
      pluginEventBus.emit("tick:second", "");
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasLoadedPlugins]);
}
