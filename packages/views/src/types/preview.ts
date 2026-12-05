import type { ComponentType } from "react";

export type PreviewVariant = "full" | "compact";
export type PreviewFit = "contain" | "cover" | "page" | "fill";
export type PreviewAlign = "center" | "top";
export type PreviewPadding = "none" | "compact" | "comfortable";

export interface PreviewSize {
  width: number;
  height: number;
}

export interface PreviewRenderProps {
  path: string;
  variant?: PreviewVariant;
  align?: PreviewAlign;
  version?: string;
  query?: string;
  matchLine?: number;
  matchText?: string;
  rawContent?: string;
}

export interface PreviewDescriptor {
  type: string;
  component: ComponentType<PreviewRenderProps>;
}
