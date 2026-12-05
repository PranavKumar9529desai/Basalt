import type { ComponentType } from "react";

export type PreviewVariant = "full" | "compact";

export interface PreviewRenderProps {
  path: string;
  variant?: PreviewVariant;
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
