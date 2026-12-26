/**
 * Editor menu layout: the submenu skeleton the right-click menu renders.
 * Commands name their row via `contextMenu.submenu`; this file owns where the
 * submenu itself sits.
 */
import type { ContextSubmenuDefinition } from "@workspace/commands/pure";
import type { ContextMenuState } from "@workspace/editor";

const isEditable = (ctx: ContextMenuState) => !ctx.isReadOnly;

const EDITOR_CONTEXT_SUBMENUS: readonly ContextSubmenuDefinition[] = Object.freeze([
  { id: "format", title: "Format", icon: "typography", group: "editor", order: 20, when: isEditable },
  { id: "paragraph", title: "Paragraph", icon: "pilcrow", group: "editor", order: 30, when: isEditable },
  { id: "insert", title: "Insert", icon: "square-plus", group: "editor", order: 40, when: isEditable },
  { id: "table", title: "Table", icon: "table", group: "editor", order: 50, when: isEditable },
  { id: "highlight", title: "Highlight", icon: "highlight", parent: "format", order: 4 },
]);

export function editorContextSubmenus(): readonly ContextSubmenuDefinition[] {
  return EDITOR_CONTEXT_SUBMENUS;
}
