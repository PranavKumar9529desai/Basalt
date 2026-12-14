import type {
  PluginEditorExtensionRegistration,
  PluginInfo,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
} from "../types";

/** Registry collections pushed or pulled from the plugin host. */
export interface PluginRegistrySnapshot {
  plugins: PluginInfo[];
  ribbonItems: PluginRibbonRegistration[];
  statusBarItems: Record<string, PluginStatusBarRegistration>;
  editorExtensions: PluginEditorExtensionRegistration[];
}

export function emptyPluginRegistry(): PluginRegistrySnapshot {
  return {
    plugins: [],
    ribbonItems: [],
    statusBarItems: {},
    editorExtensions: [],
  };
}

export function withPlugins(
  snapshot: PluginRegistrySnapshot,
  plugins: PluginInfo[],
): PluginRegistrySnapshot {
  return snapshot.plugins === plugins ? snapshot : { ...snapshot, plugins };
}

export function withRibbonItem(
  snapshot: PluginRegistrySnapshot,
  item: PluginRibbonRegistration,
): PluginRegistrySnapshot {
  const exists = snapshot.ribbonItems.some(
    (r) => r.pluginId === item.pluginId && r.commandId === item.commandId,
  );
  if (!exists) {
    return { ...snapshot, ribbonItems: [...snapshot.ribbonItems, item] };
  }
  return {
    ...snapshot,
    ribbonItems: snapshot.ribbonItems.map((r) =>
      r.pluginId === item.pluginId && r.commandId === item.commandId ? item : r,
    ),
  };
}

export function withoutRibbonItem(
  snapshot: PluginRegistrySnapshot,
  pluginId: string,
  commandId: string,
): PluginRegistrySnapshot {
  const ribbonItems = snapshot.ribbonItems.filter(
    (r) => !(r.pluginId === pluginId && r.commandId === commandId),
  );
  return ribbonItems.length === snapshot.ribbonItems.length
    ? snapshot
    : { ...snapshot, ribbonItems };
}

export function withStatusBarItem(
  snapshot: PluginRegistrySnapshot,
  item: PluginStatusBarRegistration,
): PluginRegistrySnapshot {
  return {
    ...snapshot,
    statusBarItems: { ...snapshot.statusBarItems, [item.pluginId]: item },
  };
}

export function withoutStatusBarItem(
  snapshot: PluginRegistrySnapshot,
  pluginId: string,
): PluginRegistrySnapshot {
  if (!snapshot.statusBarItems[pluginId]) return snapshot;
  const statusBarItems = { ...snapshot.statusBarItems };
  delete statusBarItems[pluginId];
  return { ...snapshot, statusBarItems };
}

export function withEditorExtension(
  snapshot: PluginRegistrySnapshot,
  registration: PluginEditorExtensionRegistration,
): PluginRegistrySnapshot {
  return {
    ...snapshot,
    editorExtensions: [...snapshot.editorExtensions, registration],
  };
}

export function withoutEditorExtensions(
  snapshot: PluginRegistrySnapshot,
  pluginId: string,
): PluginRegistrySnapshot {
  const editorExtensions = snapshot.editorExtensions.filter(
    (e) => e.pluginId !== pluginId,
  );
  return editorExtensions.length === snapshot.editorExtensions.length
    ? snapshot
    : { ...snapshot, editorExtensions };
}

/** Drop ribbon, status, and editor registrations from inactive plugins. */
export function withInactivePluginsRemoved(
  snapshot: PluginRegistrySnapshot,
  activePluginIds: Set<string>,
): PluginRegistrySnapshot {
  const statusBarItems = Object.fromEntries(
    Object.entries(snapshot.statusBarItems).filter(([pluginId]) =>
      activePluginIds.has(pluginId),
    ),
  );
  const ribbonItems = snapshot.ribbonItems.filter((r) =>
    activePluginIds.has(r.pluginId),
  );
  const editorExtensions = snapshot.editorExtensions.filter((e) =>
    activePluginIds.has(e.pluginId),
  );
  const unchanged =
    ribbonItems.length === snapshot.ribbonItems.length &&
    editorExtensions.length === snapshot.editorExtensions.length &&
    Object.keys(statusBarItems).length ===
      Object.keys(snapshot.statusBarItems).length;
  return unchanged
    ? snapshot
    : { ...snapshot, statusBarItems, ribbonItems, editorExtensions };
}
