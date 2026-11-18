import {
  CONTEXT_MENU_GROUP_ORDER,
  type Command,
  type CommandContextMenuGroup,
  type ContextSubmenuDefinition,
  type MenuItemNode,
} from "../types";

interface OrderedEntry {
  order: number;
  /** Registration order breaks `order` ties deterministically. */
  seq: number;
  node: MenuItemNode;
  separatorBefore: boolean;
}

/**
 * Builds the right-click menu for one context. Sections follow
 * `CONTEXT_MENU_GROUP_ORDER`; a submenu nests through `parent` and is ordered
 * next to commands, so it sits where its content belongs instead of being
 * appended at the bottom.
 */
export function buildContextMenuTree<TCtx extends object>(
  commands: Command[],
  submenus: readonly ContextSubmenuDefinition[],
  ctx: TCtx,
): MenuItemNode[] {
  const available = commands.filter(
    (command) =>
      command.contextMenu &&
      (!command.contextMenu.when || command.contextMenu.when(ctx)),
  );

  function rowsInGroup(group: CommandContextMenuGroup): OrderedEntry[] {
    const entries: OrderedEntry[] = [];
    for (const command of available) {
      const config = command.contextMenu!;
      if (config.group !== group || config.submenu) continue;
      entries.push(entryForCommand(command, ctx, entries.length));
    }
    for (const submenu of submenus) {
      if (submenu.parent || submenu.group !== group) continue;
      if (submenu.when && !submenu.when(ctx)) continue;
      const node = submenuNode(submenu);
      if (node) entries.push({ order: submenu.order ?? 0, seq: entries.length, node, separatorBefore: false });
    }
    return entries;
  }

  function rowsInSubmenu(parent: string, ancestors: ReadonlySet<string>): OrderedEntry[] {
    const entries: OrderedEntry[] = [];
    for (const command of available) {
      if (command.contextMenu!.submenu !== parent) continue;
      entries.push(entryForCommand(command, ctx, entries.length));
    }
    for (const submenu of submenus) {
      if (submenu.parent !== parent || ancestors.has(submenu.id)) continue;
      const node = submenuNode(submenu, new Set(ancestors).add(submenu.id));
      if (node) entries.push({ order: submenu.order ?? 0, seq: entries.length, node, separatorBefore: false });
    }
    return entries;
  }

  function submenuNode(
    submenu: ContextSubmenuDefinition,
    ancestors: ReadonlySet<string> = new Set(),
  ): MenuItemNode | null {
    const children = withSeparators(rowsInSubmenu(submenu.id, ancestors));
    if (children.length === 0) return null;
    return {
      type: "submenu",
      id: submenu.id,
      title: submenu.title,
      icon: submenu.icon,
      children,
    };
  }

  const sections = CONTEXT_MENU_GROUP_ORDER.map((group) =>
    withSeparators(rowsInGroup(group)),
  ).filter((rows) => rows.length > 0);

  const tree: MenuItemNode[] = [];
  for (const rows of sections) {
    if (tree.length > 0) tree.push({ type: "separator" });
    tree.push(...rows);
  }
  return tree;
}

function entryForCommand(
  command: Command,
  ctx: unknown,
  seq: number,
): OrderedEntry {
  const config = command.contextMenu!;
  return {
    order: config.order ?? 0,
    seq,
    separatorBefore: config.separatorBefore === true,
    node: {
      type: "command",
      command,
      label: config.labelFor?.(ctx) ?? config.label ?? command.name,
      checked: config.checked?.(ctx),
      disabled: config.disabled?.(ctx),
    },
  };
}

/** Sorts one scope, then draws the separators the rows asked for. */
function withSeparators(entries: OrderedEntry[]): MenuItemNode[] {
  entries.sort((a, b) => a.order - b.order || a.seq - b.seq);
  const rows: MenuItemNode[] = [];
  for (const entry of entries) {
    if (entry.separatorBefore && rows.length > 0) {
      rows.push({ type: "separator" });
    }
    rows.push(entry.node);
  }
  return rows;
}
