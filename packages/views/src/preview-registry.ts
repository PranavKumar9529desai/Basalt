import type { ComponentType } from "react";

export interface PreviewRenderProps {
  path: string;
  query?: string;
  matchLine?: number;
  matchText?: string;
  rawContent?: string;
}

export interface PreviewDescriptor {
  type: string;
  component: ComponentType<PreviewRenderProps>;
}

/**
 * Registry for type-aware search preview renderers (ADR-011 registry pattern).
 * Leaf types (canvas, drawing, kanban, future plugins) register rich preview
 * components that the search modal shows instead of raw code/JSON.
 *
 * A plain Map with the two operations callers use — no unregister/getAll
 * (nothing calls them; a retired leaf just stops resolving).
 */
const previews = new Map<string, PreviewDescriptor>();

export const previewRegistry = {
  register(preview: PreviewDescriptor): void {
    previews.set(preview.type, preview);
  },
  get(type: string): PreviewDescriptor | undefined {
    return previews.get(type);
  },
};

