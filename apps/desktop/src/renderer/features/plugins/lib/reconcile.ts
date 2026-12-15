import type {
  PluginCommandRegistration,
  PluginEditorExtensionRegistration,
  PluginInfo,
  PluginLeafRegistration,
  PluginRibbonRegistration,
  PluginStatusBarRegistration,
  PluginViewRegistration,
} from "../types";

/** Live `plugin://registry/*` pushes, kept apart from manifest contributions. */
export interface DynamicContributions {
  commands: PluginCommandRegistration[];
  views: PluginViewRegistration[];
  leaves: PluginLeafRegistration[];
}

/** One palette command as applied: resolved id, display name, category, icon. */
export interface ContributionCommand {
  id: string;
  name: string;
  category: string;
  icon: string;
}

/** One dock view as applied. Identity is `viewId`; the leaf is reused by it. */
export interface ContributionDock {
  viewId: string;
  title: string;
}

/** One pane leaf as applied. */
export interface ContributionLeaf {
  leafType: string;
  name: string;
  extensions: string[];
  uiDir?: string | null;
}

/** Contribution slice of one loaded plugin (manifest merged with dynamic). */
export interface PluginContributions {
  commands: ContributionCommand[];
  docks: ContributionDock[];
  leaves: ContributionLeaf[];
}

/** The slice of one plugin's contributions the bridge applies. Null when not loaded. */
export function contributionsFor(
  plugin: PluginInfo,
  dynamic: DynamicContributions,
): PluginContributions | null {
  if (plugin.status.kind !== "loaded") return null;
  return {
    commands: [
      ...plugin.commands.map((command) => ({
        id: command.command_id,
        name: `${plugin.name}: ${command.title || (command.command_id.split(":").pop() ?? command.command_id)}`,
        category: plugin.name,
        icon: command.icon,
      })),
      ...dynamic.commands
        .filter((command) => command.pluginId === plugin.id)
        .map((command) => ({
          id: command.commandId,
          name: command.title,
          category: command.pluginId || "Plugins",
          icon: command.icon,
        })),
    ],
    docks: [
      ...plugin.views.map((view) => ({
        viewId: view.view_id,
        title: view.title,
      })),
      ...dynamic.views
        .filter((view) => view.pluginId === plugin.id)
        .map((view) => ({ viewId: view.viewId, title: view.title })),
    ],
    leaves: [
      ...(plugin.leaves ?? []).map((leaf) => ({
        leafType: leaf.leaf_type,
        name: leaf.name,
        extensions: leaf.extensions,
        uiDir: leaf.ui_dir,
      })),
      ...dynamic.leaves
        .filter((leaf) => leaf.pluginId === plugin.id)
        .map((leaf) => ({
          leafType: leaf.leafType,
          name: leaf.name,
          extensions: leaf.extensions,
          uiDir: leaf.uiDir,
        })),
    ],
  };
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

/** Field-wise equality over the consumed contribution fields (no stringify). */
export function sameContributions(
  a: PluginContributions,
  b: PluginContributions,
): boolean {
  return (
    a.commands.length === b.commands.length &&
    a.commands.every(
      (command, i) =>
        command.id === b.commands[i].id &&
        command.name === b.commands[i].name &&
        command.category === b.commands[i].category &&
        command.icon === b.commands[i].icon,
    ) &&
    a.docks.length === b.docks.length &&
    a.docks.every(
      (dock, i) =>
        dock.viewId === b.docks[i].viewId && dock.title === b.docks[i].title,
    ) &&
    a.leaves.length === b.leaves.length &&
    a.leaves.every(
      (leaf, i) =>
        leaf.leafType === b.leaves[i].leafType &&
        leaf.name === b.leaves[i].name &&
        sameStrings(leaf.extensions, b.leaves[i].extensions) &&
        (leaf.uiDir ?? null) === (b.leaves[i].uiDir ?? null),
    )
  );
}

export interface PlannedApplication {
  pluginId: string;
  contributions: PluginContributions;
}

export interface PlannedDockOpen {
  pluginId: string;
  viewId: string;
  title: string;
}

/** Per-plugin diff: apply only new/changed plugins, dispose only vanished ones. */
export interface ReconcilePlan {
  apply: PlannedApplication[];
  dispose: string[];
  newDocks: PlannedDockOpen[];
}

export function planPluginReconcile(
  applied: ReadonlyMap<string, PluginContributions>,
  plugins: readonly PluginInfo[],
  dynamic: DynamicContributions,
): ReconcilePlan {
  const current = new Map<string, PluginContributions>();
  for (const plugin of plugins) {
    const contributions = contributionsFor(plugin, dynamic);
    if (contributions) current.set(plugin.id, contributions);
  }
  const apply: PlannedApplication[] = [];
  const newDocks: PlannedDockOpen[] = [];
  for (const [pluginId, contributions] of current) {
    const previous = applied.get(pluginId);
    if (previous && sameContributions(previous, contributions)) continue;
    apply.push({ pluginId, contributions });
    const previousViewIds = new Set(previous?.docks.map((dock) => dock.viewId));
    for (const dock of contributions.docks) {
      if (!previousViewIds.has(dock.viewId)) {
        newDocks.push({ pluginId, viewId: dock.viewId, title: dock.title });
      }
    }
  }
  const dispose = [...applied.keys()].filter((id) => !current.has(id));
  return { apply, dispose, newDocks };
}

export function sameCommandRegistration(
  a: PluginCommandRegistration,
  b: PluginCommandRegistration,
): boolean {
  return (
    a.pluginId === b.pluginId &&
    a.commandId === b.commandId &&
    a.title === b.title &&
    a.icon === b.icon
  );
}

export function sameViewRegistration(
  a: PluginViewRegistration,
  b: PluginViewRegistration,
): boolean {
  return (
    a.pluginId === b.pluginId &&
    a.viewId === b.viewId &&
    a.title === b.title &&
    a.icon === b.icon
  );
}

export function sameLeafRegistration(
  a: PluginLeafRegistration,
  b: PluginLeafRegistration,
): boolean {
  return (
    a.pluginId === b.pluginId &&
    a.leafType === b.leafType &&
    a.name === b.name &&
    sameStrings(a.extensions, b.extensions) &&
    a.icon === b.icon &&
    (a.uiDir ?? null) === (b.uiDir ?? null)
  );
}

export function sameRibbonRegistration(
  a: PluginRibbonRegistration,
  b: PluginRibbonRegistration,
): boolean {
  return (
    a.pluginId === b.pluginId &&
    a.icon === b.icon &&
    a.tooltip === b.tooltip &&
    a.commandId === b.commandId
  );
}

export function sameStatusBarRegistration(
  a: PluginStatusBarRegistration,
  b: PluginStatusBarRegistration,
): boolean {
  return a.pluginId === b.pluginId && a.text === b.text && a.tooltip === b.tooltip;
}

export function sameEditorExtensionRegistration(
  a: PluginEditorExtensionRegistration,
  b: PluginEditorExtensionRegistration,
): boolean {
  return (
    a.pluginId === b.pluginId &&
    a.specKind === b.specKind &&
    a.jsonPayload === b.jsonPayload
  );
}
