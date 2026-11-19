import {
  createElement,
  type ComponentType,
  type ReactNode,
} from "react";

import {
  COMMAND_GLYPHS,
  COMMAND_ICON_GLYPHS,
  type CommandGlyphName,
  type GlyphCommandIconName,
} from "./glyphs";

export interface CommandIconProps {
  size?: number;
  stroke?: number;
  className?: string;
}

function SvgFrame({
  size = 16,
  stroke = 1.75,
  className,
  children,
}: CommandIconProps & { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {children}
    </svg>
  );
}

function GlyphIcon({
  glyph,
  ...props
}: CommandIconProps & { glyph: CommandGlyphName }) {
  return (
    <SvgFrame {...props}>
      {COMMAND_GLYPHS[glyph].map(([tag, attrs], index) =>
        createElement(tag, { key: index, ...attrs }),
      )}
    </SvgFrame>
  );
}

function CloseTabIcon(props: CommandIconProps) {
  return (
    <SvgFrame {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v4" />
      <path d="M15 4v4" />
      <path d="m9 12 6 6" />
      <path d="m15 12-6 6" />
    </SvgFrame>
  );
}

function ClosePaneIcon(props: CommandIconProps) {
  return (
    <SvgFrame {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M11 4v16" />
      <path d="m14 10 4 4" />
      <path d="m18 10-4 4" />
    </SvgFrame>
  );
}

function TabNumberIcon({
  number,
  ...props
}: CommandIconProps & { number: number }) {
  return (
    <SvgFrame {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M8 4v4" />
      <path d="M16 4v4" />
      <text
        x="12"
        y="16.5"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
        fontSize="10"
        fontWeight="600"
        fontFamily="var(--sat-font-sans)"
      >
        {number}
      </text>
    </SvgFrame>
  );
}

function makeTabNumberIcon(number: number): ComponentType<CommandIconProps> {
  return function TabNumber(props: CommandIconProps) {
    return <TabNumberIcon number={number} {...props} />;
  };
}

function MarkdownIcon(props: CommandIconProps) {
  return (
    <SvgFrame {...props}>
      <path d="M4 6v12" />
      <path d="M4 12l4 4 4-4" />
      <path d="M14 6v12" />
      <path d="M14 12l3 3 3-3" />
    </SvgFrame>
  );
}

function TableOffIcon(props: CommandIconProps) {
  return (
    <SvgFrame {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18" />
      <path d="M9 4v16" />
      <path d="m4 20 16-16" />
    </SvgFrame>
  );
}

const CUSTOM_COMMAND_ICONS = {
  "close-tab": CloseTabIcon,
  "close-pane": ClosePaneIcon,
  "close-others": (props: CommandIconProps) => (
    <GlyphIcon glyph="copy-x" {...props} />
  ),
  "close-right": (props: CommandIconProps) => (
    <GlyphIcon glyph="panel-right-close" {...props} />
  ),
  "split-view": (props: CommandIconProps) => (
    <GlyphIcon glyph="columns-2" {...props} />
  ),
  "split-right": (props: CommandIconProps) => (
    <GlyphIcon glyph="panel-right" {...props} />
  ),
  "split-down": (props: CommandIconProps) => (
    <GlyphIcon glyph="panels-top-bottom" {...props} />
  ),
  markdown: MarkdownIcon,
  "quick-open": (props: CommandIconProps) => (
    <GlyphIcon glyph="file-search" {...props} />
  ),
  "table-off": TableOffIcon,
  "tab-1": makeTabNumberIcon(1),
  "tab-2": makeTabNumberIcon(2),
  "tab-3": makeTabNumberIcon(3),
  "tab-4": makeTabNumberIcon(4),
  "tab-5": makeTabNumberIcon(5),
  "tab-6": makeTabNumberIcon(6),
  "tab-7": makeTabNumberIcon(7),
  "tab-8": makeTabNumberIcon(8),
  "tab-9": makeTabNumberIcon(9),
} as const;

export type CommandIconName =
  | GlyphCommandIconName
  | keyof typeof CUSTOM_COMMAND_ICONS;

/**
 * Compatibility names for plugin-provided icons and older command metadata.
 * New command metadata uses the semantic names from `glyphs/names.ts`.
 */
export const LEGACY_COMMAND_ICON_ALIASES = {
  IconArrowDown: "arrow-down",
  IconArrowLeft: "arrow-left",
  IconArrowRight: "arrow-right",
  IconArrowUp: "arrow-up",
  IconArrowsSort: "sort",
  IconBlockquote: "quote",
  IconBold: "bold",
  IconBook: "book",
  IconCalculator: "calculator",
  IconCalendar: "calendar",
  IconCalendarEvent: "calendar-event",
  IconCalendarMonth: "calendar",
  IconCalendarOff: "calendar-off",
  IconCalendarPlus: "calendar-plus",
  IconCalendarWeek: "calendar-week",
  IconCheckbox: "checkbox",
  IconChevronDown: "chevron-down",
  IconChevronLeft: "chevron-left",
  IconChevronRight: "chevron-right",
  IconCircleDot: "circle-dot",
  IconClipboard: "clipboard",
  IconCode: "code",
  IconColumnInsertLeft: "column-insert-left",
  IconColumnInsertRight: "column-insert-right",
  IconColumnRemove: "column-remove",
  IconColumns: "columns",
  IconCommand: "command",
  IconCopy: "copy",
  IconCornerDownLeft: "corner-down-left",
  IconDeviceFloppy: "save",
  IconEdit: "edit",
  IconEraser: "eraser",
  IconExternalLink: "external-link",
  IconFilePlus: "new-file",
  IconFileSearch: "quick-open",
  IconFileSpreadsheet: "file-spreadsheet",
  IconFileText: "file-text",
  IconFlag: "flag",
  IconFolder: "folder",
  IconFolderOpen: "folder-open",
  IconFolderPlus: "folder-plus",
  IconGauge: "gauge",
  IconH1: "heading-1",
  IconH2: "heading-2",
  IconH3: "heading-3",
  IconHighlight: "highlight",
  IconHistory: "history",
  IconItalic: "italic",
  IconLayout: "layout",
  IconLayoutBoardSplit: "split-view",
  IconLayoutColumns: "columns",
  IconLayoutGrid: "layout-grid",
  IconLayoutKanban: "kanban",
  IconLayoutNavbar: "split-down",
  IconLayoutSidebar: "panel-left",
  IconLayoutSidebarRight: "panel-right",
  IconLink: "link",
  IconMarkdown: "markdown",
  IconMath: "math",
  IconMinus: "minus",
  IconNote: "note",
  IconNumber1: "tab-1",
  IconNumber2: "tab-2",
  IconNumber3: "tab-3",
  IconNumber4: "tab-4",
  IconNumber5: "tab-5",
  IconNumber6: "tab-6",
  IconNumber7: "tab-7",
  IconNumber8: "tab-8",
  IconNumber9: "tab-9",
  IconPalette: "palette",
  IconPercentage: "percent",
  IconPencil: "pencil",
  IconPilcrow: "pilcrow",
  IconPinned: "pin",
  IconPlayerPause: "pause",
  IconPlayerPlay: "play",
  IconPlayerStop: "circle-stop",
  IconPlus: "plus",
  IconPrinter: "printer",
  IconRectangleVertical: "panel",
  IconRefresh: "refresh",
  IconReplace: "replace",
  IconRowInsertBottom: "row-insert-bottom",
  IconRowInsertTop: "row-insert-top",
  IconScissors: "scissors",
  IconSearch: "search",
  IconSelectAll: "select-all",
  IconSettings: "settings",
  IconSitemap: "graph",
  IconSquarePlus: "square-plus",
  IconStrikethrough: "strikethrough",
  IconTable: "table",
  IconTableOff: "table-off",
  IconTemplate: "template",
  IconTrash: "trash",
  IconTypography: "typography",
  IconWand: "wand",
  IconWriting: "writing",
  IconX: "close",
} as const satisfies Record<string, CommandIconName>;

export type LegacyCommandIconName = keyof typeof LEGACY_COMMAND_ICON_ALIASES;

export function resolveCommandIconName(
  name: string | undefined,
): CommandIconName | undefined {
  if (!name) return undefined;
  if (name in LEGACY_COMMAND_ICON_ALIASES) {
    return LEGACY_COMMAND_ICON_ALIASES[
      name as LegacyCommandIconName
    ] as CommandIconName;
  }
  if (name in COMMAND_ICON_GLYPHS) {
    return name as keyof typeof COMMAND_ICON_GLYPHS;
  }
  if (name in CUSTOM_COMMAND_ICONS) {
    return name as keyof typeof CUSTOM_COMMAND_ICONS;
  }
  return undefined;
}

export function CommandIcon({
  name,
  ...props
}: CommandIconProps & { name: CommandIconName }) {
  const custom = CUSTOM_COMMAND_ICONS[name as keyof typeof CUSTOM_COMMAND_ICONS];
  if (custom) return createElement(custom, props);

  const glyph = COMMAND_ICON_GLYPHS[name as keyof typeof COMMAND_ICON_GLYPHS];
  if (!glyph) return null;
  return <GlyphIcon glyph={glyph} {...props} />;
}

/**
 * Resolve a metadata/plugin icon name to a component the command service can
 * instantiate with `{ size }`. Returns `undefined` for unknown names so the
 * caller renders an icon-less row instead of throwing.
 */
export function resolveCommandIcon(
  name: string | undefined,
): ComponentType<CommandIconProps> | undefined {
  const resolved = resolveCommandIconName(name);
  if (!resolved) return undefined;
  return function ResolvedCommandIcon(props: CommandIconProps) {
    return <CommandIcon name={resolved} {...props} />;
  };
}
