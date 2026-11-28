/** Inline and block formatting commands (Format ▸ / Paragraph ▸ submenus). */
import type { CommandDeclaration } from "@workspace/commands";
import {
  HIGHLIGHT_COLORS,
  type ContextMenuState,
} from "@workspace/editor";
import {
  clearFormatting,
  formatBold,
  formatCode,
  formatComment,
  formatHighlight,
  formatItalic,
  formatStrikethrough,
  toggleInlineMath,
} from "@workspace/editor/formatting";
import {
  setBody,
  setHeading,
  toggleBulletList,
  toggleNumberedList,
  toggleQuote,
  toggleTaskList,
} from "@workspace/editor/formatting-block";
import {
  onActiveView,
  editorCommandDeclarations,
  type EditorCommandDef,
} from "./editorCommandContext";

const highlightColorCommands: EditorCommandDef[] = HIGHLIGHT_COLORS.map(
  (color, index): EditorCommandDef => ({
    id: `editor:highlight-${color.id}`,
    name: `Highlight: ${color.label}`,
    category: "Format",
    icon: (
      <span
        className="inline-block size-3.5 rounded-full"
        style={{
          backgroundColor: color.swatch || "transparent",
          boxShadow: color.swatch
            ? "none"
            : "inset 0 0 0 1px var(--sat-layout-border)",
        }}
      />
    ),
    contextMenu: {
      group: "editor",
      submenu: "highlight",
      label: color.label,
      order: index + 1,
      checked: (ctx: ContextMenuState) => ctx.highlightColor === color.id,
    },
    callback: onActiveView((view) => formatHighlight(view, color.id)),
  }),
);

function paragraphRow(
  order: number,
  checked: (ctx: ContextMenuState) => boolean,
  separatorBefore = false,
): EditorCommandDef["contextMenu"] {
  return {
    group: "editor",
    submenu: "paragraph",
    order,
    checked,
    separatorBefore,
  };
}

const headingCommands: EditorCommandDef[] = ([1, 2, 3, 4, 5, 6] as const).map(
  (level): EditorCommandDef => ({
    id: `editor:h${level}`,
    name: `Heading ${level}`,
    category: "Format",
    contextMenu: paragraphRow(
      3 + level,
      (ctx) => ctx.blockType.kind === "heading" && ctx.blockType.level === level,
    ),
    callback: onActiveView((view) => setHeading(view, level)),
  }),
);

const formatCommands: EditorCommandDef[] = [
  {
    id: "editor:bold",
    defaultKeybinding: "CmdOrCtrl+B",
    when: "editorFocused",
    name: "Bold",
    category: "Format",
    contextMenu: { group: "editor", submenu: "format", order: 1 },
    callback: onActiveView(formatBold),
  },
  {
    id: "editor:italic",
    defaultKeybinding: "CmdOrCtrl+I",
    when: "editorFocused",
    name: "Italic",
    category: "Format",
    contextMenu: { group: "editor", submenu: "format", order: 2 },
    callback: onActiveView(formatItalic),
  },
  {
    id: "editor:strikethrough",
    defaultKeybinding: "CmdOrCtrl+Shift+X",
    when: "editorFocused",
    name: "Strikethrough",
    category: "Format",
    contextMenu: { group: "editor", submenu: "format", order: 3 },
    callback: onActiveView(formatStrikethrough),
  },
  {
    id: "editor:code",
    name: "Code",
    category: "Format",
    contextMenu: {
      group: "editor",
      submenu: "format",
      order: 5,
      separatorBefore: true,
    },
    callback: onActiveView(formatCode),
  },
  {
    id: "editor:math",
    name: "Math",
    category: "Format",
    contextMenu: { group: "editor", submenu: "format", order: 6 },
    callback: onActiveView(toggleInlineMath),
  },
  {
    id: "editor:comment",
    name: "Comment",
    category: "Format",
    contextMenu: { group: "editor", submenu: "format", order: 7 },
    callback: onActiveView(formatComment),
  },
  {
    id: "editor:highlight",
    name: "Highlight",
    category: "Format",
    // Not a context-menu row: the Highlight submenu lists the colours.
    callback: onActiveView((view) => formatHighlight(view)),
  },
  ...highlightColorCommands,
  {
    id: "editor:clear-formatting",
    name: "Clear formatting",
    category: "Format",
    contextMenu: {
      group: "editor",
      submenu: "format",
      order: 8,
      separatorBefore: true,
    },
    callback: onActiveView(clearFormatting),
  },
];

const paragraphCommands: EditorCommandDef[] = [
  {
    id: "editor:bullet-list",
    name: "Bullet list",
    category: "Format",
    contextMenu: paragraphRow(1, (ctx) => ctx.blockType.kind === "bullet-list"),
    callback: onActiveView(toggleBulletList),
  },
  {
    id: "editor:numbered-list",
    name: "Numbered list",
    category: "Format",
    contextMenu: paragraphRow(2, (ctx) => ctx.blockType.kind === "numbered-list"),
    callback: onActiveView(toggleNumberedList),
  },
  {
    id: "editor:task-list",
    name: "Task list",
    category: "Format",
    contextMenu: paragraphRow(3, (ctx) => ctx.blockType.kind === "task-list"),
    callback: onActiveView(toggleTaskList),
  },
  ...headingCommands,
  {
    id: "editor:body",
    name: "Body",
    category: "Format",
    contextMenu: paragraphRow(10, (ctx) => ctx.blockType.kind === "paragraph"),
    callback: onActiveView(setBody),
  },
  {
    id: "editor:quote",
    name: "Quote",
    category: "Format",
    contextMenu: paragraphRow(11, (ctx) => ctx.blockType.kind === "quote", true),
    callback: onActiveView(toggleQuote),
  },
];

export function editorFormatCommandDeclarations(): CommandDeclaration[] {
  return editorCommandDeclarations([...formatCommands, ...paragraphCommands]);
}
