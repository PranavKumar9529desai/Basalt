import {
  createElement,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { GLYPHS, COMMAND_ICON_GLYPHS, ICON_ALIASES, type GlyphName } from "./glyphs";
import { OBSIDIAN_GLYPH_MARKUP, type ObsidianGlyphName } from "./ObsidianIcons";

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
  "use no memo";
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
  "use no memo";
  return (
    <SvgFrame {...props}>
      {GLYPHS[glyph].map(([tag, attrs], index) =>
        createElement(tag, { key: index, ...attrs }),
      )}
    </SvgFrame>
  );
}

/** Obsidian-vendored glyphs (no Tabler geometry) render from their static markup. */
function ObsidianGlyphIcon({
  name,
  ...props
}: IconProps & { name: ObsidianGlyphName }) {
  "use no memo";
  return (
    <SvgFrame {...props}>
      <g dangerouslySetInnerHTML={{ __html: OBSIDIAN_GLYPH_MARKUP[name] }} />
    </SvgFrame>
  );
}

function CloseTabIcon(props: IconProps) {
  "use no memo";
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
  "use no memo";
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
  "use no memo";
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
    "use no memo";
    return <TabNumberIcon number={number} {...props} />;
  };
}

function MarkdownIcon(props: IconProps) {
  "use no memo";
  return (
    <SvgFrame {...props}>
      <path d="M4 6v12" />
      <path d="M4 12l4 4 4-4" />
      <path d="M14 6v12" />
      <path d="M14 12l3 3 3-3" />
    </SvgFrame>
  );
}

const DOCUMENT_OUTLINE = [
  "M14 3v4a1 1 0 0 0 1 1h4",
  "M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2",
];

function FilePdfIcon(props: IconProps) {
  "use no memo";
  return (
    <SvgFrame {...props}>
      {DOCUMENT_OUTLINE.map((d) => (
        <path key={d} d={d} />
      ))}
      <path d="M8 18v-5" />
      <path d="M8 13h2.2a2.5 2.5 0 0 1 0 5H8" />
      <path d="M12.5 18v-5" />
      <path d="M12.5 13H14a2.5 2.5 0 0 1 0 5h-1.5" />
      <path d="M16.5 18v-5h2.5" />
      <path d="M16.5 15.8h2" />
    </SvgFrame>
  );
}

function FileWordIcon(props: IconProps) {
  "use no memo";
  return (
    <SvgFrame {...props}>
      {DOCUMENT_OUTLINE.map((d) => (
        <path key={d} d={d} />
      ))}
      <path d="M7.5 13.5l1.8 5 2.2-4.5 2.2 4.5 1.8-5" />
    </SvgFrame>
  );
}

function PresentationIcon(props: IconProps) {
  "use no memo";
  return (
    <SvgFrame {...props}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M12 16v2" />
      <path d="M7 21l5-5 5 5" />
      <path d="M9.8 18.8h4.4" />
    </SvgFrame>
  );
}

function TableOffIcon(props: IconProps) {
  "use no memo";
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
  "close-others": (props: IconProps) => {
    "use no memo";
    return <GlyphIcon glyph="copy-x" {...props} />;
  },
  "close-right": (props: IconProps) => {
    "use no memo";
    return <GlyphIcon glyph="panel-right-close" {...props} />;
  },
  "split-view": (props: IconProps) => {
    "use no memo";
    return <GlyphIcon glyph="between-vertical-start" {...props} />;
  },
  "split-right": (props: IconProps) => {
    "use no memo";
    return <GlyphIcon glyph="panel-right" {...props} />;
  },
  "split-down": (props: IconProps) => {
    "use no memo";
    return <GlyphIcon glyph="panels-top-bottom" {...props} />;
  },
  markdown: MarkdownIcon,
  "file-pdf": FilePdfIcon,
  "file-word": FileWordIcon,
  presentation: PresentationIcon,
  "quick-open": (props: IconProps) => {
    "use no memo";
    return <GlyphIcon glyph="file-search" {...props} />;
  },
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

const ALIAS_LOOKUP = new Map<string, string>(ICON_ALIASES);

type ResolvedIcon =
  | { kind: "glyph"; name: GlyphName }
  | { kind: "custom"; name: keyof typeof CUSTOM_ICONS }
  | { kind: "obsidian"; name: ObsidianGlyphName };

/** The one ordered path: documented alias, custom primitive, then geometry. */
function resolveIconTarget(name: string | undefined): ResolvedIcon | undefined {
  if (!name) return undefined;
  const key = ALIAS_LOOKUP.get(name) ?? name;
  if (key in CUSTOM_ICONS) {
    return { kind: "custom", name: key as keyof typeof CUSTOM_ICONS };
  }
  const glyph = (COMMAND_ICON_GLYPHS as Record<string, string | undefined>)[key] ?? key;
  if (glyph in GLYPHS) return { kind: "glyph", name: glyph as GlyphName };
  if (key in OBSIDIAN_GLYPH_MARKUP) {
    return { kind: "obsidian", name: key as ObsidianGlyphName };
  }
  return undefined;
}

const glyphComponents = new Map<GlyphName, ComponentType<IconProps>>();

function glyphComponent(name: GlyphName): ComponentType<IconProps> {
  let component = glyphComponents.get(name);
  if (!component) {
    component = (props: IconProps) => {
      "use no memo";
      return <GlyphIcon glyph={name} {...props} />;
    };
    glyphComponents.set(name, component);
  }
  return component;
}

/** Resolve a metadata or plugin icon name to the component shared with `Icon`. */
const obsidianGlyphComponents = new Map<
  ObsidianGlyphName,
  ComponentType<IconProps>
>();

function obsidianGlyphComponent(
  name: ObsidianGlyphName,
): ComponentType<IconProps> {
  let component = obsidianGlyphComponents.get(name);
  if (!component) {
    component = (props: IconProps) => {
      "use no memo";
      return <ObsidianGlyphIcon {...props} name={name} />;
    };
    obsidianGlyphComponents.set(name, component);
  }
  return component;
}

export function resolveIcon(
  name: string | undefined,
): ComponentType<IconProps> | undefined {
  const target = resolveIconTarget(name);
  if (!target) return undefined;
  if (target.kind === "custom") {
    return (CUSTOM_ICONS as Record<string, ComponentType<IconProps>>)[target.name];
  }
  return target.kind === "obsidian"
    ? obsidianGlyphComponent(target.name)
    : glyphComponent(target.name);
}

export function resolveIconName(name: string | undefined): IconName | undefined {
  const target = resolveIconTarget(name);
  return target ? (target.name as IconName) : undefined;
}

export function Icon({ name, ...props }: IconProps & { name: IconName }) {
  "use no memo";
  const Component = resolveIcon(name);
  return Component ? createElement(Component, props) : null;
}
