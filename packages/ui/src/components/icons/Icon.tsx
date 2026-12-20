import {
  createElement,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { COMMAND_ICON_GLYPHS, GLYPHS, type GlyphName } from "./glyphs";
import { customIconParts, type CustomIconName } from "./customIcons";
import {
  OBSIDIAN_GLYPH_MARKUP,
  type ObsidianGlyphName,
} from "./ObsidianIcons";
import { resolveIconTarget, type ResolvedIcon } from "./target";

export interface IconProps
  extends Omit<SVGProps<SVGSVGElement>, "stroke" | "width" | "height"> {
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

const REACT_SVG_ATTR_NAMES: Record<string, string> = {
  "text-anchor": "textAnchor",
  "font-size": "fontSize",
  "font-weight": "fontWeight",
  "font-family": "fontFamily",
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
};

function reactSvgAttrs(
  attrs: Readonly<Record<string, string>>,
): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const [name, value] of Object.entries(attrs)) {
    mapped[REACT_SVG_ATTR_NAMES[name] ?? name] = value;
  }
  return mapped;
}

function IconTarget({
  resolved,
  ...props
}: IconProps & { resolved: ResolvedIcon }) {
  return (
    <SvgFrame {...props}>
      {resolved.kind === "glyph"
        ? GLYPHS[resolved.name].map(([tag, attrs], index) =>
            createElement(tag, { key: index, ...attrs }),
          )
        : resolved.kind === "obsidian"
          ? (
              <g
                dangerouslySetInnerHTML={{
                  __html: OBSIDIAN_GLYPH_MARKUP[resolved.name],
                }}
              />
            )
          : (customIconParts(resolved.name) ?? []).map((part, index) => {
              const [tag, attrs, text] = part as readonly [
                string,
                Readonly<Record<string, string>>,
                string | undefined,
              ];
              return createElement(
                tag,
                { key: index, ...reactSvgAttrs(attrs) },
                text,
              );
            })}
    </SvgFrame>
  );
}

export type IconName =
  | GlyphName
  | keyof typeof COMMAND_ICON_GLYPHS
  | CustomIconName
  | ObsidianGlyphName;

const iconComponents = new Map<string, ComponentType<IconProps>>();

function componentForTarget(target: ResolvedIcon): ComponentType<IconProps> {
  const key = `${target.kind}:${target.name}`;
  let component = iconComponents.get(key);
  if (!component) {
    component = (props: IconProps) => <IconTarget resolved={target} {...props} />;
    iconComponents.set(key, component);
  }
  return component;
}

export function resolveIcon(
  name: string | undefined,
): ComponentType<IconProps> | undefined {
  const target = resolveIconTarget(name);
  return target ? componentForTarget(target) : undefined;
}

export function resolveIconName(name: string | undefined): IconName | undefined {
  const target = resolveIconTarget(name);
  return target ? (target.name as IconName) : undefined;
}

export function Icon({ name, ...props }: IconProps & { name: IconName }) {
  const Component = resolveIcon(name);
  return Component ? createElement(Component, props) : null;
}
