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
  PluginNoticePayload,
  PluginViewRegistration,
} from "../types";

/**
 * usePluginBridge — wires WASM plugin events and contributions from the Rust
 * host into the app-side registries (ADR-018 command palette & dock views).
 *
 * Runs for the session lifetime:
 * 1. Listens for live `plugin://registry/command` events and registers them into `commandService`.
 * 2. Listens for live `plugin://registry/view` events and registers them into `viewRegistry`.
 * 3. Listens for `plugin://notice` events to surface notices.
 * 4. Syncs loaded plugins from `usePluginsStore`, registering any commands declared at boot.
 */
export function usePluginBridge(): void {
  const plugins = usePluginsStore((s) => s.plugins);
  const registeredCommands = useRef<Set<string>>(new Set());
  const registeredViews = useRef<Set<string>>(new Set());

  // 1. Sync commands from plugin store snapshots (handles initial boot and state changes)
  useEffect(() => {
    const loaded = plugins.filter((p) => p.status.kind === "loaded");
    const activeCommandIds = new Set<string>();

    for (const plugin of loaded) {
      for (const cmdId of plugin.commands) {
        activeCommandIds.add(cmdId);
        if (!registeredCommands.current.has(cmdId)) {
          registeredCommands.current.add(cmdId);
          commandService.register({
            id: cmdId,
            name: `${plugin.name}: ${cmdId.split(":").pop() ?? cmdId}`,
            category: plugin.name,
            callback: () => runPluginCommand(cmdId),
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
  }, [plugins]);

  // 2. Tauri event listeners for dynamic contributions and notices
  useEffect(() => {
    const unlisteners: (() => void)[] = [];
    const commands = registeredCommands.current;
    const views = registeredViews.current;

    const regCmd = listen<PluginCommandRegistration>(
      "plugin://registry/command",
      (event) => {
        const { commandId, title, pluginId } = event.payload;
        commands.add(commandId);
        commandService.register({
          id: commandId,
          name: title,
          category: pluginId || "Plugins",
          callback: () => runPluginCommand(commandId),
        });
      },
    );
    regCmd.then((u) => unlisteners.push(u)).catch(() => {});

    const regView = listen<PluginViewRegistration>(
      "plugin://registry/view",
      (event) => {
        const { viewId, title, pluginId } = event.payload;
        if (!views.has(viewId)) {
          views.add(viewId);
          viewRegistry.register({
            type: viewId,
            name: title,
            side: "right",
            icon: IconPlug,
            component: () => (
              <PluginViewStub
                viewId={viewId}
                title={title}
                pluginId={pluginId}
              />
            ),
          });
        }
      },
    );
    regView.then((u) => unlisteners.push(u)).catch(() => {});

    const regNotice = listen<PluginNoticePayload>(
      "plugin://notice",
      (event) => {
        // Log notice; UI toast integration
        console.info(`[plugin notice] ${event.payload.message}`);
      },
    );
    regNotice.then((u) => unlisteners.push(u)).catch(() => {});

    return () => {
      for (const u of unlisteners) {
        u();
      }
      for (const cmdId of commands) {
        commandService.unregister(cmdId);
      }
      for (const viewId of views) {
        viewRegistry.unregister(viewId);
      }
    };
  }, []);
}
