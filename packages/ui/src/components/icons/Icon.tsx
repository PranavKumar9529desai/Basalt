import {
  createElement,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { COMMAND_ICON_GLYPHS, type GlyphName, type ObsidianGlyphName } from "./glyphs";
import { type CustomIconName } from "./customIcons";
import { type IconGeometry } from "./geometry";
import { resolveIconTarget } from "./target";

export interface IconProps
  extends Omit<SVGProps<SVGSVGElement>, "stroke" | "width" | "height"> {
  size?: number;
  stroke?: number;
}

const REACT_SVG_ATTR_NAMES: Record<string, string> = {
  "text-anchor": "textAnchor",
  "font-size": "fontSize",
  "font-weight": "fontWeight",
  "font-family": "fontFamily",
  "fill-rule": "fillRule",
  "clip-rule": "clipRule",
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

function SvgFrame({
  geometry,
  size = 16,
  stroke = 1.75,
  strokeWidth,
  fill,
  strokeLinecap,
  strokeLinejoin,
  viewBox,
  children,
  ...rest
}: IconProps & { geometry: IconGeometry; children: ReactNode }) {
  const hasStroke = geometry.frame.stroke !== null;
  return (
    <svg
      {...rest}
      aria-hidden={rest["aria-hidden"] ?? true}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={viewBox ?? geometry.frame.viewBox}
      fill={fill ?? geometry.frame.fill}
      stroke={hasStroke ? (geometry.frame.stroke ?? undefined) : undefined}
      strokeWidth={hasStroke ? (strokeWidth ?? stroke) : undefined}
      strokeLinecap={hasStroke ? (strokeLinecap ?? "round") : undefined}
      strokeLinejoin={hasStroke ? (strokeLinejoin ?? "round") : undefined}
    >
      {children}
    </svg>
  );
}

function IconTarget({ geometry, ...props }: IconProps & { geometry: IconGeometry }) {
  return (
    <SvgFrame geometry={geometry} {...props}>
      {geometry.parts.map(([tag, attrs, text], index) =>
        createElement(
          tag,
          { key: index, ...reactSvgAttrs(attrs) },
          text,
        ),
      )}
    </SvgFrame>
  );
}

export type IconName =
  | GlyphName
  | keyof typeof COMMAND_ICON_GLYPHS
  | CustomIconName
  | ObsidianGlyphName;

const iconComponents = new Map<string, ComponentType<IconProps>>();

function componentForTarget(target: IconGeometry): ComponentType<IconProps> {
  const key = target.name;
  let component = iconComponents.get(key);
  if (!component) {
    component = (props: IconProps) => <IconTarget geometry={target} {...props} />;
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
