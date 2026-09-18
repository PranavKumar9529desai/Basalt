import { IconPlug } from "@tabler/icons-react";
import { listen } from "@tauri-apps/api/event";
import { commandService } from "@workspace/commands";
import { viewRegistry } from "@workspace/views";
import { useEffect, useRef } from "react";

import { PluginViewStub } from "../components/PluginViewStub";
import { runPluginCommand } from "../lib/api";
import { usePluginsStore } from "../store";
import type {
  PluginCommandRegistration,
  PluginModalPayload,
  PluginNoticePayload,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
  PluginViewRegistration,
} from "../types";

/**
 * usePluginBridge — wires WASM plugin events and contributions from the Rust
 * host into the app-side registries and workbench store.
 *
 * Runs for the session lifetime:
 * 1. Listens for live `plugin://registry/command` events and registers them into `commandService`.
 * 2. Listens for live `plugin://registry/view` events and registers them into `viewRegistry`.
 * 3. Listens for `plugin://registry/ribbon` and updates `ribbonItems`.
 * 4. Listens for `plugin://registry/status-bar` and updates `statusBarItems`.
 * 5. Listens for `plugin://modal` and opens the modal dialog.
 * 6. Listens for `plugin://notice` events to surface notices.
 * 7. Syncs loaded plugins from `usePluginsStore`, registering any commands/views declared at boot.
 */
export function usePluginBridge(): void {
  const plugins = usePluginsStore((s) => s.plugins);
  const loadPlugins = usePluginsStore((s) => s.loadPlugins);
  const addNotice = usePluginsStore((s) => s.addNotice);
  const addRibbonItem = usePluginsStore((s) => s.addRibbonItem);
  const setStatusBarItem = usePluginsStore((s) => s.setStatusBarItem);
  const openModal = usePluginsStore((s) => s.openModal);
  const cleanupInactivePlugins = usePluginsStore((s) => s.cleanupInactivePlugins);
  const registeredCommands = useRef<Set<string>>(new Set());
  const registeredViews = useRef<Set<string>>(new Set());
  const viewsByPlugin = useRef<Map<string, Map<string, PluginViewRegistration>>>(new Map());

  // 0. Auto-load plugins from backend immediately on mount
  useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  // 1. Sync commands and views from plugin store snapshots (handles initial boot and state changes)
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
            callback: () => void runPluginCommand(cmdId).catch((err) => {
              console.error(`[plugin command error] ${cmdId}:`, err);
            }),
          });
        }
      }
      // Register dock views from the boot snapshot. The live
      // `plugin://registry/view` event (emitted during host boot) races webview
      // mounting and can be lost — the snapshot is the reliable source (T16).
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
              <PluginViewStub
                viewId={reg.viewId}
                title={reg.title}
                pluginId={reg.pluginId}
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
                <PluginViewStub
                  viewId={viewId}
                  title={reg.title}
                  pluginId={pluginId}
                />
              ),
            });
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

    // Clean up inactive plugins from store (ribbon, status-bar)
    cleanupInactivePlugins(activePluginIds);
  }, [plugins, cleanupInactivePlugins]);

  // 2. Tauri event listeners for dynamic contributions and notices
  useEffect(() => {
    let active = true;
    const cleanups: (() => void)[] = [];
    const commands = registeredCommands.current;
    const views = registeredViews.current;
    const pluginViews = viewsByPlugin.current;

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
              callback: () => void runPluginCommand(commandId).catch((err) => {
                console.error(`[plugin command error] ${commandId}:`, err);
              }),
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
                <PluginViewStub
                  viewId={reg.viewId}
                  title={reg.title}
                  pluginId={reg.pluginId}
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
      listen<PluginNoticePayload>(
        "plugin://notice",
        (event) => {
          console.info(`[plugin notice] ${event.payload.message}`);
          addNotice(event.payload.message, event.payload.timeoutMs);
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
    };
  }, [addNotice, addRibbonItem, setStatusBarItem, openModal]);
}
