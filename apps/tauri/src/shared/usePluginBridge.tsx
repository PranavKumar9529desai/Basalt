import { IconPlug } from "@tabler/icons-react";
import { listen } from "@tauri-apps/api/event";
import { commandService, resolveIcon } from "@workspace/commands";
import { viewRegistry, type ViewProps } from "@workspace/views";
import { createElement, useCallback, useEffect, useRef } from "react";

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
  pluginEventBus,
} from "../features/plugins";
import { useTabsStore } from "../features/tabs";
import { PluginIframeLeaf } from "./PluginIframeLeaf";
import { PluginLeafHost } from "./PluginLeafHost";

/**
 * usePluginBridge — Central cross-feature orchestrator for plugin contributions (ADR-048, ADR-049).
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

  // Registration helpers shared by the snapshot effect and the live event
  // listeners, so a command/view/leaf has exactly one registration path.
  // Stable (only refs + store actions, never recomputed per render).
  const runCommand = useCallback((commandId: string) => {
    void runPluginCommand(commandId).catch((err) => {
      console.error(`[plugin command error] ${commandId}:`, err);
    });
  }, []);

  const registerCommandOnce = useCallback(
    (
      commandId: string,
      name: string,
      category: string,
      callback: () => void,
      iconName?: string,
    ) => {
      if (registeredCommands.current.has(commandId)) return;
      registeredCommands.current.add(commandId);
      const IconComponent = iconName ? resolveIcon(iconName) : undefined;
      commandService.register({
        id: commandId,
        name,
        category,
        callback,
        icon: IconComponent
          ? createElement(IconComponent, { size: 16 })
          : undefined,
      });
    },
    [],
  );
  const registerViewOnce = useCallback(
    (registration: PluginViewRegistration) => {
      if (registeredViews.current.has(registration.viewId)) return;
      registeredViews.current.add(registration.viewId);
      const { pluginId, viewId, title } = registration;
      viewRegistry.register({
        type: viewId,
        name: title,
        side: "right",
        icon: IconPlug,
        component: () => (
          <PluginViewHost viewId={viewId} title={title} pluginId={pluginId} />
        ),
      });
      dockOpenView("right", viewId, { expand: false });
    },
    [dockOpenView],
  );

  const registerLeafOnce = useCallback(
    (registration: PluginLeafRegistration) => {
      if (registeredLeaves.current.has(registration.leafType)) return;
      registeredLeaves.current.add(registration.leafType);
      const { pluginId, leafType, name, extensions, uiDir } = registration;
      viewRegistry.register({
        type: leafType,
        name,
        placement: "pane",
        extensions,
        pluginId,
        // Plugins own their extensions: `default` beats core `builtin` claims.
        // Plugin claims skip the content-mode filter, so `dataMode` is inert here.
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
      });
    },
    [],
  );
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
      for (const cmd of plugin.commands) {
        activeCommandIds.add(cmd.commandId);
        registerCommandOnce(
          cmd.commandId,
          `${plugin.name}: ${cmd.title || (cmd.commandId.split(":").pop() ?? cmd.commandId)}`,
          plugin.name,
          () => runCommand(cmd.commandId),
          cmd.icon,
        );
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
        registerViewOnce(reg);
      }

      // Register custom workspace leaves from the boot snapshot (ADR-049)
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
          uiDir: leaf.uiDir,
        };
        map.set(leaf.leafType, reg);
        registerLeafOnce(reg);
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
        for (const reg of viewsMap.values()) {
          registerViewOnce(reg);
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

    // Sync custom leaves on enable / disable (ADR-049)
    for (const [pluginId, leavesMap] of leavesByPlugin.current) {
      if (activePluginIds.has(pluginId)) {
        for (const reg of leavesMap.values()) {
          registerLeafOnce(reg);
        }
      } else {
        for (const leafType of leavesMap.keys()) {
          if (registeredLeaves.current.has(leafType)) {
            viewRegistry.unregister(leafType);
            registeredLeaves.current.delete(leafType);
          }
        }
      }
    }

    // Clean up inactive plugins from workbench store slices
    cleanupInactivePlugins(activePluginIds);
  }, [
    plugins,
    cleanupInactivePlugins,
    dockOpenView,
    registerCommandOnce,
    registerViewOnce,
    registerLeafOnce,
    runCommand,
  ]);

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
          const { commandId, title, icon, pluginId } = event.payload;
          registerCommandOnce(
            commandId,
            title,
            pluginId || "Plugins",
            () => runCommand(commandId),
            icon,
          );
        },
      ),
    );

    track(
      listen<PluginViewRegistration>("plugin://registry/view", (event) => {
        const reg = event.payload;
        let map = pluginViews.get(reg.pluginId);
        if (!map) {
          map = new Map();
          pluginViews.set(reg.pluginId, map);
        }
        map.set(reg.viewId, reg);
        registerViewOnce(reg);
      }),
    );

    track(
      listen<PluginLeafRegistration>("plugin://registry/leaf", (event) => {
        const reg = event.payload;
        let map = pluginLeaves.get(reg.pluginId);
        if (!map) {
          map = new Map();
          pluginLeaves.set(reg.pluginId, map);
        }
        map.set(reg.leafType, reg);
        registerLeafOnce(reg);
      }),
    );

    track(
      listen<PluginRibbonRegistration>("plugin://registry/ribbon", (event) => {
        addRibbonItem(event.payload);
      }),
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
      listen<PluginModalPayload>("plugin://modal", (event) => {
        openModal(event.payload);
      }),
    );

    track(
      listen<PluginPromptPayload>("plugin://ui/prompt", (event) => {
        openPrompt(event.payload);
      }),
    );

    track(
      listen<PluginOpenLeafPayload>("plugin://ui/open-leaf", (event) => {
        const leafType = event.payload.leafType;
        if (!viewRegistry.get(leafType)) {
          console.warn(`[plugins] open-leaf for unregistered leaf ${leafType}`);
          return;
        }
        openView(leafType, {
          title: viewRegistry.get(leafType)?.name ?? leafType,
        });
      }),
    );

    track(
      listen<PluginNoticePayload>("plugin://notice", (event) => {
        addNotice(event.payload.message, event.payload.timeoutMs);
      }),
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
      listen<PluginEventMessage>("plugin://event", (event) => {
        pluginEventBus.emitLocal(event.payload.name, event.payload.payload);
      }),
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
        viewRegistry.unregister(leafType);
      }
    };
  }, [
    addNotice,
    addRibbonItem,
    setStatusBarItem,
    addEditorExtension,
    openModal,
    openPrompt,
    dockOpenView,
    openView,
    registerCommandOnce,
    registerViewOnce,
    registerLeafOnce,
    runCommand,
  ]);

  // 3. Heartbeat ticker (ADR-048)
  // Emits `tick:second` every 1000ms to drive active timers and guest instruments (e.g. Pomodoro)
  // whenever at least one plugin is loaded.
  const hasLoadedPlugins = plugins.some((p) => p.status.kind === "loaded");
  useEffect(() => {
    if (!hasLoadedPlugins) return;

    const timer = window.setInterval(() => {
      pluginEventBus.emit("tick:second", "");
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasLoadedPlugins]);
}
