import { IconPlug } from "@tabler/icons-react";
import { listen } from "@tauri-apps/api/event";
import { commandService } from "@workspace/commands";
import { leafRegistry, viewRegistry } from "@workspace/views";
import { useEffect, useRef } from "react";

import {
  PluginViewHost,
  runPluginCommand,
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
} from "../features/plugins";
import { useTabsStore } from "../features/tabs";
import { PluginLeafHost } from "./PluginLeafHost";
import { pluginEventBus } from "./pluginEventBus";

/**
 * usePluginBridge — Central cross-feature orchestrator for plugin contributions (ADR-056, ADR-057).
 *
 * Placed in `shared/` per CONVENTIONS §2.3 to mediate between `features/plugins`, `features/tabs`,
 * `commandService`, `viewRegistry`, and `leafRegistry` without violating feature boundaries.
 */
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

  const registeredCommands = useRef<Set<string>>(new Set());
  const registeredViews = useRef<Set<string>>(new Set());
  const registeredLeaves = useRef<Set<string>>(new Set());
  const viewsByPlugin = useRef<
    Map<string, Map<string, PluginViewRegistration>>
  >(new Map());
  const leavesByPlugin = useRef<
    Map<string, Map<string, PluginLeafRegistration>>
  >(new Map());

  // 0. Auto-load plugins from backend immediately on mount
  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  // 1. Sync commands and views from plugin store snapshots
  useEffect(() => {
    const loaded = plugins.filter((p) => p.status.kind === "loaded");
    const activeCommandIds = new Set<string>();
    const activePluginIds = new Set(loaded.map((p) => p.id));

    for (const plugin of loaded) {
      for (const cmdId of plugin.commands) {
        activeCommandIds.add(cmdId);
        if (!registeredCommands.current.has(cmdId)) {
          registeredCommands.current.add(cmdId);
          commandService.register({
            id: cmdId,
            name: `${plugin.name}: ${cmdId.split(":").pop() ?? cmdId}`,
            category: plugin.name,
            callback: () => {
              void runPluginCommand(cmdId).catch((err) => {
                console.error(`[plugin command error] ${cmdId}:`, err);
              });
            },
          });
        }
      }

      // Register dock views from the boot snapshot
      for (const view of plugin.views) {
        let map = viewsByPlugin.current.get(plugin.id);
        if (!map) {
          map = new Map();
          viewsByPlugin.current.set(plugin.id, map);
        }
        const reg: PluginViewRegistration = {
          pluginId: plugin.id,
          viewId: view.viewId,
          title: view.title,
          icon: view.icon,
        };
        map.set(view.viewId, reg);
        if (!registeredViews.current.has(view.viewId)) {
          registeredViews.current.add(view.viewId);
          viewRegistry.register({
            type: view.viewId,
            name: reg.title,
            side: "right",
            icon: IconPlug,
            component: () => (
              <PluginViewHost
                viewId={reg.viewId}
                title={reg.title}
                pluginId={reg.pluginId}
              />
            ),
          });
          // Materialize into dock
          dockOpenView("right", view.viewId, { expand: false });
        }
      }

      // Register custom workspace leaves from the boot snapshot (ADR-057)
      for (const leaf of plugin.leaves ?? []) {
        let map = leavesByPlugin.current.get(plugin.id);
        if (!map) {
          map = new Map();
          leavesByPlugin.current.set(plugin.id, map);
        }
        const reg: PluginLeafRegistration = {
          pluginId: plugin.id,
          leafType: leaf.leafType,
          name: leaf.name,
          extensions: leaf.extensions,
          icon: leaf.icon,
        };
        map.set(leaf.leafType, reg);
        if (!registeredLeaves.current.has(leaf.leafType)) {
          registeredLeaves.current.add(leaf.leafType);
          leafRegistry.register({
            type: leaf.leafType,
            name: leaf.name,
            extensions: leaf.extensions,
            pluginId: plugin.id,
            component: (props) => (
              <PluginLeafHost
                leafType={leaf.leafType}
                pluginId={plugin.id}
                {...props}
              />
            ),
          });
        }
      }
    }

    // Unregister commands for plugins that are disabled or removed
    for (const cmdId of registeredCommands.current) {
      if (!activeCommandIds.has(cmdId)) {
        commandService.unregister(cmdId);
        registeredCommands.current.delete(cmdId);
      }
    }

    // Sync views on enable / disable
    for (const [pluginId, viewsMap] of viewsByPlugin.current) {
      if (activePluginIds.has(pluginId)) {
        for (const [viewId, reg] of viewsMap) {
          if (!registeredViews.current.has(viewId)) {
            registeredViews.current.add(viewId);
            viewRegistry.register({
              type: viewId,
              name: reg.title,
              side: "right",
              icon: IconPlug,
              component: () => (
                <PluginViewHost
                  viewId={viewId}
                  title={reg.title}
                  pluginId={pluginId}
                />
              ),
            });
            dockOpenView("right", viewId, { expand: false });
          }
        }
      } else {
        for (const viewId of viewsMap.keys()) {
          if (registeredViews.current.has(viewId)) {
            viewRegistry.unregister(viewId);
            registeredViews.current.delete(viewId);
          }
        }
      }
    }

    // Sync custom leaves on enable / disable (ADR-057)
    for (const [pluginId, leavesMap] of leavesByPlugin.current) {
      if (activePluginIds.has(pluginId)) {
        for (const [leafType, reg] of leavesMap) {
          if (!registeredLeaves.current.has(leafType)) {
            registeredLeaves.current.add(leafType);
            leafRegistry.register({
              type: leafType,
              name: reg.name,
              extensions: reg.extensions,
              pluginId,
              component: (props) => (
                <PluginLeafHost
                  leafType={leafType}
                  pluginId={pluginId}
                  {...props}
                />
              ),
            });
          }
        }
      } else {
        for (const leafType of leavesMap.keys()) {
          if (registeredLeaves.current.has(leafType)) {
            leafRegistry.unregister(leafType);
            registeredLeaves.current.delete(leafType);
          }
        }
      }
    }

    // Clean up inactive plugins from workbench store slices
    cleanupInactivePlugins(activePluginIds);
  }, [plugins, cleanupInactivePlugins, dockOpenView]);

  // 2. Tauri event listeners for dynamic contributions and notices
  useEffect(() => {
    let active = true;
    const cleanups: (() => void)[] = [];
    const commands = registeredCommands.current;
    const views = registeredViews.current;
    const leaves = registeredLeaves.current;
    const pluginViews = viewsByPlugin.current;
    const pluginLeaves = leavesByPlugin.current;

    const track = (promise: Promise<() => void>) => {
      promise
        .then((unlisten) => {
          if (active) {
            cleanups.push(unlisten);
          } else {
            unlisten();
          }
        })
        .catch(() => {});
    };

    track(
      listen<PluginCommandRegistration>(
        "plugin://registry/command",
        (event) => {
          const { commandId, title, pluginId } = event.payload;
          if (!commands.has(commandId)) {
            commands.add(commandId);
            commandService.register({
              id: commandId,
              name: title,
              category: pluginId || "Plugins",
              callback: () => {
                void runPluginCommand(commandId).catch((err) => {
                  console.error(`[plugin command error] ${commandId}:`, err);
                });
              },
            });
          }
        },
      ),
    );

    track(
      listen<PluginViewRegistration>(
        "plugin://registry/view",
        (event) => {
          const reg = event.payload;
          let map = pluginViews.get(reg.pluginId);
          if (!map) {
            map = new Map();
            pluginViews.set(reg.pluginId, map);
          }
          map.set(reg.viewId, reg);

          if (!views.has(reg.viewId)) {
            views.add(reg.viewId);
            viewRegistry.register({
              type: reg.viewId,
              name: reg.title,
              side: "right",
              icon: IconPlug,
              component: () => (
                <PluginViewHost
                  viewId={reg.viewId}
                  title={reg.title}
                  pluginId={reg.pluginId}
                />
              ),
            });
            dockOpenView("right", reg.viewId, { expand: false });
          }
        },
      ),
    );

    track(
      listen<PluginLeafRegistration>(
        "plugin://registry/leaf",
        (event) => {
          const reg = event.payload;
          let map = pluginLeaves.get(reg.pluginId);
          if (!map) {
            map = new Map();
            pluginLeaves.set(reg.pluginId, map);
          }
          map.set(reg.leafType, reg);

          if (!leaves.has(reg.leafType)) {
            leaves.add(reg.leafType);
            leafRegistry.register({
              type: reg.leafType,
              name: reg.name,
              extensions: reg.extensions,
              pluginId: reg.pluginId,
              component: (props) => (
                <PluginLeafHost
                  leafType={reg.leafType}
                  pluginId={reg.pluginId}
                  {...props}
                />
              ),
            });
          }
        },
      ),
    );

    track(
      listen<PluginRibbonRegistration>(
        "plugin://registry/ribbon",
        (event) => {
          addRibbonItem(event.payload);
        },
      ),
    );

    track(
      listen<PluginStatusBarRegistration>(
        "plugin://registry/status-bar",
        (event) => {
          setStatusBarItem(event.payload);
        },
      ),
    );

    track(
      listen<PluginModalPayload>(
        "plugin://modal",
        (event) => {
          openModal(event.payload);
        },
      ),
    );

    track(
      listen<PluginPromptPayload>(
        "plugin://ui/prompt",
        (event) => {
          openPrompt(event.payload);
        },
      ),
    );

    track(
      listen<PluginOpenLeafPayload>(
        "plugin://ui/open-leaf",
        (event) => {
          const leafType = event.payload.leafType;
          if (!leafRegistry.get(leafType)) {
            console.warn(
              `[plugins] open-leaf for unregistered leaf ${leafType}`,
            );
            return;
          }
          openView(leafType, {
            title: leafRegistry.get(leafType)?.name ?? leafType,
          });
        },
      ),
    );

    track(
      listen<PluginNoticePayload>(
        "plugin://notice",
        (event) => {
          addNotice(event.payload.message, event.payload.timeoutMs);
        },
      ),
    );

    track(
      listen<PluginEditorExtensionRegistration>(
        "plugin://editor/extension",
        (event) => {
          addEditorExtension(event.payload);
        },
      ),
    );

    track(
      listen<PluginEventMessage>(
        "plugin://event",
        (event) => {
          pluginEventBus.emitLocal(event.payload.name, event.payload.payload);
        },
      ),
    );

    return () => {
      active = false;
      for (const u of cleanups) {
        u();
      }
      for (const cmdId of commands) {
        commandService.unregister(cmdId);
      }
      for (const viewId of views) {
        viewRegistry.unregister(viewId);
      }
      for (const leafType of leaves) {
        leafRegistry.unregister(leafType);
      }
    };
  }, [addNotice, addRibbonItem, setStatusBarItem, addEditorExtension, openModal, openPrompt, dockOpenView, openView]);
}
