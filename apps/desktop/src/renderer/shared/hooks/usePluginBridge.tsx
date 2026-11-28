import { resolveIcon } from "@workspace/ui/components/icons";
import { DisposableStore } from "@workspace/utils";
import { listen } from "@workspace/platform";
import { commandService } from "@workspace/commands";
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
} from "../../features/plugins";
import { useTabsStore } from "../../features/tabs";
import { PluginIframeLeaf } from "../components/PluginIframeLeaf";
import { PluginLeafHost } from "../components/PluginLeafHost";

/**
 * usePluginBridge — Central cross-feature orchestrator for plugin contributions (ADR-049, ADR-049).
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
        available: () => true,
        action: callback,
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
        icon: resolveIcon("plug")!,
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
        activeCommandIds.add(cmd.command_id);
        registerCommandOnce(
          cmd.command_id,
          `${plugin.name}: ${cmd.title || (cmd.command_id.split(":").pop() ?? cmd.command_id)}`,
          plugin.name,
          () => runCommand(cmd.command_id),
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
          viewId: view.view_id,
          title: view.title,
          icon: view.icon,
        };
        map.set(view.view_id, reg);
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
          leafType: leaf.leaf_type,
          name: leaf.name,
          extensions: leaf.extensions,
          icon: leaf.icon,
          uiDir: leaf.ui_dir,
        };
        map.set(leaf.leaf_type, reg);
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

  // 2. Host event listeners for dynamic contributions and notices
  useEffect(() => {
    const store = new DisposableStore();
    const commands = registeredCommands.current;
    const views = registeredViews.current;
    const leaves = registeredLeaves.current;
    const pluginViews = viewsByPlugin.current;
    const pluginLeaves = leavesByPlugin.current;

    store.add(
      listen<PluginCommandRegistration>(
        "plugin://registry/command",
        (payload) => {
          const { commandId, title, icon, pluginId } = payload;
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

    store.add(
      listen<PluginViewRegistration>("plugin://registry/view", (payload) => {
        const reg = payload;
        let map = pluginViews.get(reg.pluginId);
        if (!map) {
          map = new Map();
          pluginViews.set(reg.pluginId, map);
        }
        map.set(reg.viewId, reg);
        registerViewOnce(reg);
      }),
    );

    store.add(
      listen<PluginLeafRegistration>("plugin://registry/leaf", (payload) => {
        const reg = payload;
        let map = pluginLeaves.get(reg.pluginId);
        if (!map) {
          map = new Map();
          pluginLeaves.set(reg.pluginId, map);
        }
        map.set(reg.leafType, reg);
        registerLeafOnce(reg);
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

    return () => {
      store.dispose();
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

  // 3. Heartbeat ticker (ADR-049)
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
