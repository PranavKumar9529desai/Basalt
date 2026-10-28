import type { Command, ContextSubmenuDefinition } from "../types";

export type MenuItemNode =
  | { type: "command"; command: Command }
  | { type: "submenu"; id: string; title: string; icon?: React.ReactNode; children: MenuItemNode[] }
  | { type: "separator" };

export interface MenuTreeContext {
  [key: string]: any;
}

export function buildContextMenuTree(
  commands: Command[],
  ctx: MenuTreeContext,
): MenuItemNode[] {
  // 1. Collect all submenu definitions
  const submenus = new Map<string, ContextSubmenuDefinition>();
  for (const cmd of commands) {
    if (cmd.contextSubmenus) {
      for (const sub of cmd.contextSubmenus) {
        submenus.set(sub.id, sub);
      }
    }
  }

  // 2. Filter commands and submenus available in the current context
  const availableCommands = commands.filter((cmd) => {
    if (!cmd.contextMenu) return false;
    if (cmd.contextMenu.when && !cmd.contextMenu.when(ctx)) return false;
    return true;
  });

  const availableSubmenus = new Set(submenus.keys());

  // 3. Group by top-level group
  const groups = new Map<string, MenuItemNode[]>();
  for (const cmd of availableCommands) {
    const group = cmd.contextMenu!.group;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push({ type: "command", command: cmd });
  }

  // 4. Sort each group by order
  for (const group of groups.values()) {
    group.sort((a, b) => {
      const aOrder = a.type === "command" ? (a.command.contextMenu?.order ?? 0) : 0;
      const bOrder = b.type === "command" ? (b.command.contextMenu?.order ?? 0) : 0;
      return aOrder - bOrder;
    });
  }

  // 5. Build a flat ordered list of top-level groups, inserting separators between them
  const result: MenuItemNode[] = [];
  const orderedGroups = Array.from(groups.keys()).sort(); // deterministic order
  for (let i = 0; i < orderedGroups.length; i++) {
    if (i > 0) result.push({ type: "separator" });
    result.push(...groups.get(orderedGroups[i])!);
  }

  // Group commands by submenu
  const submenuGroups = new Map<string, MenuItemNode[]>();
  const topLevelNodes: MenuItemNode[] = [];

  for (const node of result) {
    if (node.type === "command") {
      const submenuId = node.command.contextMenu?.submenu;
      if (submenuId && submenus.has(submenuId)) {
        if (!submenuGroups.has(submenuId)) submenuGroups.set(submenuId, []);
        submenuGroups.get(submenuId)!.push(node);
      } else {
        topLevelNodes.push(node);
      }
    } else {
      topLevelNodes.push(node);
    }
  }

  // Build submenu nodes
  const submenuNodes = new Map<string, MenuItemNode>();
  for (const [id, def] of submenus.entries()) {
    if (availableSubmenus.has(id)) {
      const children = submenuGroups.get(id) ?? [];
      if (children.length > 0) {
        submenuNodes.set(id, {
          type: "submenu",
          id,
          title: def.title,
          icon: def.icon,
          children,
        });
      }
    }
  }

  // Insert submenu nodes into top-level groups at the right position
  const finalResult: MenuItemNode[] = [];
  let currentGroup = "";
  for (const node of topLevelNodes) {
    if (node.type === "command") {
      const group = node.command.contextMenu!.group;
      if (group !== currentGroup) {
        if (currentGroup !== "") finalResult.push({ type: "separator" });
        currentGroup = group;
      }
      finalResult.push(node);
    } else {
      finalResult.push(node);
    }
  }

  // Append submenu nodes
  for (const [_id, node] of submenuNodes.entries()) {
    if (node.type === "submenu" && node.children.length > 0) {
      finalResult.push({ type: "separator" });
      finalResult.push(node);
    }
  }

  return finalResult;
}
