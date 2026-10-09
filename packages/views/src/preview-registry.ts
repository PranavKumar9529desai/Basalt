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
 * Leaf types (canvas, drawing, kanban, future plugins) register rich preview components
 * that are displayed in the search modal preview pane instead of raw code/JSON.
 */
export class PreviewRegistry {
  private previews = new Map<string, PreviewDescriptor>();

  register(preview: PreviewDescriptor): void {
    this.previews.set(preview.type, preview);
  }

  unregister(type: string): void {
    this.previews.delete(type);
  }

  get(type: string): PreviewDescriptor | undefined {
    return this.previews.get(type);
  }

  getAll(): PreviewDescriptor[] {
    return [...this.previews.values()];
  }
}

export const previewRegistry = new PreviewRegistry();
