/**
 * dockCommands — app-level registrations for side-dock commands (ADR-043).
 *
 * Registered at runtime (not module scope) because the `dock:open-*` command
 * names and icons are derived from the view registry, which is populated
 * after this module evaluates (registrations.ts imports later in the Shell
 * module graph). Toggling commands read the docks store directly; open
 * commands expand the dock and activate the view.
 */
import { createElement } from "react";
import { commandService } from "@workspace/commands";
import { viewRegistry } from "@workspace/views";
import { useTabsStore } from "../../features/tabs";

let registered = false;

export function registerDockCommands(): void {
  if (registered) return;
  registered = true;

  const store = () => useTabsStore.getState();

  commandService.register({
    id: "dock:toggle-left",
    name: "Toggle left dock",
    category: "Workspace",
    callback: () => {
      const dock = store().docks.left;
      store().dockSetCollapsed("left", dock ? !dock.collapsed : true);
    },
  });

  commandService.register({
    id: "dock:toggle-right",
    name: "Toggle right dock",
    category: "Workspace",
    callback: () => {
      const dock = store().docks.right;
      store().dockSetCollapsed("right", dock ? !dock.collapsed : true);
    },
  });

  commandService.registerCommand("dock:toggle-both", () => {
    const sides = ["left", "right"] as const;
    for (const side of sides) store().dockBuildDefaults(side);
    const docks = store().docks;
    const anyOpen = sides.some((side) => {
      const dock = docks[side];
      return Boolean(dock && !dock.collapsed);
    });
    for (const side of sides) store().dockSetCollapsed(side, anyOpen);
  });

  for (const view of viewRegistry.getAll()) {
    if (!view.side) continue;
    commandService.register({
      id: `dock:open-${view.type}`,
      name: `Open ${view.name}`,
      category: "Dock",
      icon: view.icon ? createElement(view.icon, { size: 16 }) : undefined,
      callback: () => {
        store().dockOpenView(view.side!, view.type, { expand: true });
      },
    });
  }
}
