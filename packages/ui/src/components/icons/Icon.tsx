import {
  createElement,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { GLYPHS, COMMAND_ICON_GLYPHS, type GlyphName } from "./glyphs";

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "stroke" | "width" | "height"> {
  size?: number;
  stroke?: number;
}

function SvgFrame({
  size = 16,
  stroke = 1.75,
  strokeWidth,
  fill,
  strokeLinecap,
  strokeLinejoin,
  children,
  ...rest
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      {...rest}
      aria-hidden={rest["aria-hidden"] ?? true}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ?? "none"}
      stroke="currentColor"
      strokeWidth={strokeWidth ?? stroke}
      strokeLinecap={strokeLinecap ?? "round"}
      strokeLinejoin={strokeLinejoin ?? "round"}
    >
      {children}
    </svg>
  );
}

function GlyphIcon({ glyph, ...props }: IconProps & { glyph: GlyphName }) {
  return (
    <SvgFrame {...props}>
      {GLYPHS[glyph].map(([tag, attrs], index) =>
        createElement(tag, { key: index, ...attrs }),
      )}
    </SvgFrame>
  );
}

function CloseTabIcon(props: IconProps) {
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

function ClosePaneIcon(props: IconProps) {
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
}: IconProps & { number: number }) {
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

function makeTabNumberIcon(number: number): ComponentType<IconProps> {
  return function TabNumber(props: IconProps) {
    return <TabNumberIcon number={number} {...props} />;
  };
}

function MarkdownIcon(props: IconProps) {
  return (
    <SvgFrame {...props}>
      <path d="M4 6v12" />
      <path d="M4 12l4 4 4-4" />
      <path d="M14 6v12" />
      <path d="M14 12l3 3 3-3" />
    </SvgFrame>
  );
}

function TableOffIcon(props: IconProps) {
  return (
    <SvgFrame {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18" />
      <path d="M9 4v16" />
      <path d="m4 20 16-16" />
    </SvgFrame>
  );
}

const CUSTOM_ICONS = {
  "close-tab": CloseTabIcon,
  "close-pane": ClosePaneIcon,
  "close-others": (props: IconProps) => <GlyphIcon glyph="copy-x" {...props} />,
  "close-right": (props: IconProps) => (
    <GlyphIcon glyph="panel-right-close" {...props} />
  ),
  "split-view": (props: IconProps) => <GlyphIcon glyph="between-vertical-start" {...props} />,
  "split-right": (props: IconProps) => <GlyphIcon glyph="panel-right" {...props} />,
  "split-down": (props: IconProps) => <GlyphIcon glyph="panels-top-bottom" {...props} />,
  markdown: MarkdownIcon,
  "quick-open": (props: IconProps) => <GlyphIcon glyph="file-search" {...props} />,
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

export type IconName =
  | GlyphName
  | keyof typeof COMMAND_ICON_GLYPHS
  | keyof typeof CUSTOM_ICONS;

/**
 * Compatibility names for plugin-provided icons and older command metadata.
 * New metadata uses the semantic names from `glyphs/names.ts`.
 */
export const LEGACY_ICON_ALIASES = {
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
} as const;

export type LegacyIconName = keyof typeof LEGACY_ICON_ALIASES;

/** Resolve any supported name to a glyph key, including legacy Tabler names. */
export function resolveIconName(name: string | undefined): IconName | undefined {
  if (!name) return undefined;
  const alias = (LEGACY_ICON_ALIASES as Record<string, string | undefined>)[name];
  const key = alias ?? name;
  const glyph = (COMMAND_ICON_GLYPHS as Record<string, string | undefined>)[key] ?? key;
  if (glyph in GLYPHS) return glyph as GlyphName;
  if (key in CUSTOM_ICONS) return key as keyof typeof CUSTOM_ICONS;
  return undefined;
}

export function Icon({ name, ...props }: IconProps & { name: IconName }) {
  const custom = (CUSTOM_ICONS as Record<string, ComponentType<IconProps>>)[name];
  if (custom) return createElement(custom, props);
  const glyph = resolveIconName(name);
  if (!glyph || !(glyph in GLYPHS)) return null;
  return <GlyphIcon glyph={glyph as GlyphName} {...props} />;
}

/**
 * Resolve a metadata/plugin icon name to a component the command service can
 * instantiate with `{ size }`. Unknown names yield `undefined` so callers
 * render an icon-less row instead of throwing.
 */
export function resolveIcon(
  name: string | undefined,
): ComponentType<IconProps> | undefined {
  const resolved = resolveIconName(name);
  if (!resolved) return undefined;
  return function ResolvedIcon(props: IconProps) {
    return createElement(Icon, { ...props, name: resolved as IconName });
  };
}
