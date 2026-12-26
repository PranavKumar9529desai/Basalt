/** One SVG child part; `text` is optional text content. */
export type IconPart = readonly [
  tag: string,
  attrs: Readonly<Record<string, string>>,
  text?: string,
];

/** Frame attributes shared by the React and DOM icon adapters. */
export interface IconFrame {
  viewBox: string;
  fill: string;
  /** `null` means the icon is fill-only and emits no stroke attributes. */
  stroke: string | null;
}

/** A resolved icon geometry, shared by both rendering adapters. */
export interface IconGeometry {
  readonly name: string;
  readonly parts: readonly IconPart[];
  readonly frame: IconFrame;
}

export const DEFAULT_ICON_FRAME: IconFrame = Object.freeze({
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
});
