/**
 * Editor menu layout: the submenu skeleton the right-click menu renders.
 * Commands name their row via `contextMenu.submenu`; this file owns where the
 * submenu itself sits.
 */
import { commandService, type ContextSubmenuDefinition } from "@workspace/commands";
import { IconHighlight, IconPilcrow, IconSquarePlus, IconTable, IconTypography } from "@tabler/icons-react";

import { HIGHLIGHT_COLORS } from "@workspace/editor";

export const EDITOR_CONTEXT_SUBMENUS: ContextSubmenuDefinition[] = [
  { id: "format", title: "Format", icon: <IconTypography size={16} />, group: "editor", order: 20 },
  { id: "paragraph", title: "Paragraph", icon: <IconPilcrow size={16} />, group: "editor", order: 30 },
  { id: "insert", title: "Insert", icon: <IconSquarePlus size={16} />, group: "editor", order: 40 },
  { id: "table", title: "Table", icon: <IconTable size={16} />, group: "editor", order: 50 },
  { id: "highlight", title: "Highlight", icon: <IconHighlight size={16} />, parent: "format", order: 4 },
];

/** Highlight colours as submenu rows: one definition per palette entry. */
export const HIGHLIGHT_SUBMENU_ROWS = HIGHLIGHT_COLORS.length;

export function registerEditorMenuLayout(): void {
  for (const submenu of EDITOR_CONTEXT_SUBMENUS) {
    commandService.registerContextSubmenu(submenu);
  }
}
