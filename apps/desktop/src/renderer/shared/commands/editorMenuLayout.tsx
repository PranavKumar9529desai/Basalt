/**
 * Editor menu layout: the submenu skeleton the right-click menu renders.
 * Commands name their row via `contextMenu.submenu`; this file owns where the
 * submenu itself sits.
 */
import { Icon } from "@workspace/ui/components/icons";
import { commandService, type ContextSubmenuDefinition } from "@workspace/commands";
import type { ContextMenuState } from "@workspace/editor";

const isEditable = (ctx: ContextMenuState) => !ctx.isReadOnly;

const EDITOR_CONTEXT_SUBMENUS: ContextSubmenuDefinition[] = [
  { id: "format", title: "Format", icon: <Icon name="typography" size={16} />, group: "editor", order: 20, when: isEditable },
  { id: "paragraph", title: "Paragraph", icon: <Icon name="pilcrow" size={16} />, group: "editor", order: 30, when: isEditable },
  { id: "insert", title: "Insert", icon: <Icon name="square-plus" size={16} />, group: "editor", order: 40, when: isEditable },
  { id: "table", title: "Table", icon: <Icon name="table" size={16} />, group: "editor", order: 50, when: isEditable },
  { id: "highlight", title: "Highlight", icon: <Icon name="highlight" size={16} />, parent: "format", order: 4 },
];

export function registerEditorMenuLayout(): void {
  for (const submenu of EDITOR_CONTEXT_SUBMENUS) {
    commandService.registerContextSubmenu(submenu);
  }
}
