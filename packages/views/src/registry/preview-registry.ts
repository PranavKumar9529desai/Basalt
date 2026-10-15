import type { PreviewDescriptor } from "../types";

export class PreviewRegistry {
  private previews = new Map<string, PreviewDescriptor>();

  register(preview: PreviewDescriptor): void {
    this.previews.set(preview.type, preview);
  }

  get(type: string): PreviewDescriptor | undefined {
    return this.previews.get(type);
  }

  getAll(): PreviewDescriptor[] {
    return [...this.previews.values()];
  }
}

export const previewRegistry = new PreviewRegistry();
