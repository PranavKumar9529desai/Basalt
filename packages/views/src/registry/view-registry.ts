import type { ViewDescriptor, ViewPlacement, ViewSide } from "../types";

/**
 * ViewRegistry — central authoritative registry of workbench views.
 * Unifies dock panels and central editor tab panes into one registration surface.
 */
export class ViewRegistry {
  private views = new Map<string, ViewDescriptor>();
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  register(view: ViewDescriptor): void {
    if (this.views.has(view.type)) {
      console.warn(`View "${view.type}" is already registered. Overwriting.`);
    }
    this.views.set(view.type, view);
    this.notify();
  }

  unregister(type: string): void {
    if (this.views.delete(type)) {
      this.notify();
    }
  }

  /** Unregister all views registered by a specific plugin. */
  unregisterPluginViews(pluginId: string): void {
    let changed = false;
    for (const [type, view] of this.views.entries()) {
      if (view.pluginId === pluginId) {
        this.views.delete(type);
        changed = true;
      }
    }
    if (changed) {
      this.notify();
    }
  }

  unregisterExcept(validTypes: Set<string>): void {
    let changed = false;
    for (const type of this.views.keys()) {
      if (!validTypes.has(type)) {
        this.views.delete(type);
        changed = true;
      }
    }
    if (changed) {
      this.notify();
    }
  }

  get(type: string): ViewDescriptor | undefined {
    return this.views.get(type);
  }

  getAll(): ViewDescriptor[] {
    return [...this.views.values()];
  }

  /** All views for a side dock, in registration order. */
  getBySide(side: ViewSide): ViewDescriptor[] {
    return [...this.views.values()].filter((v) => v.side === side);
  }

  /** All views matching a placement constraint ("dock", "pane", or "both"). */
  getByPlacement(placement: ViewPlacement): ViewDescriptor[] {
    return [...this.views.values()].filter(
      (v) => (v.placement ?? "both") === placement || (v.placement ?? "both") === "both",
    );
  }

  /**
   * Resolve a file path to a registered view type via extension (longest extension match wins).
   */
  viewTypeForPath(path: string): string | null {
    const lower = path.toLowerCase();
    let bestMatch: { type: string; len: number } | null = null;
    for (const view of this.views.values()) {
      if (!view.extensions) continue;
      for (const ext of view.extensions) {
        if (lower.endsWith(ext.toLowerCase())) {
          if (!bestMatch || ext.length > bestMatch.len) {
            bestMatch = { type: view.type, len: ext.length };
          }
        }
      }
    }
    return bestMatch ? bestMatch.type : null;
  }
}

export const viewRegistry = new ViewRegistry();
