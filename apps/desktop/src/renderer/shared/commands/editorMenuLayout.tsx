/**
 * Editor menu layout: the submenu skeleton the right-click menu renders.
 * Commands name their row via `contextMenu.submenu`; this file owns where the
 * submenu itself sits.
 */
import { commandService, type ContextSubmenuDefinition } from "@workspace/commands";
import type { ContextMenuState } from "@workspace/editor";
import { IconHighlight, IconPilcrow, IconSquarePlus, IconTable, IconTypography } from "@tabler/icons-react";

const isEditable = (ctx: ContextMenuState) => !ctx.isReadOnly;

const EDITOR_CONTEXT_SUBMENUS: ContextSubmenuDefinition[] = [
  { id: "format", title: "Format", icon: <IconTypography size={16} />, group: "editor", order: 20, when: isEditable },
  { id: "paragraph", title: "Paragraph", icon: <IconPilcrow size={16} />, group: "editor", order: 30, when: isEditable },
  { id: "insert", title: "Insert", icon: <IconSquarePlus size={16} />, group: "editor", order: 40, when: isEditable },
  { id: "table", title: "Table", icon: <IconTable size={16} />, group: "editor", order: 50, when: isEditable },
  { id: "highlight", title: "Highlight", icon: <IconHighlight size={16} />, parent: "format", order: 4 },
];

export function registerEditorMenuLayout(): void {
  for (const submenu of EDITOR_CONTEXT_SUBMENUS) {
    commandService.registerContextSubmenu(submenu);
  }
}
