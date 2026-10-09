import type { ViewDescriptor, ViewSide } from "./types";

/**
 * ViewRegistry — central registry of workbench views (ADR-011).
 *
 * Same pattern as CommandService: providers register by string key,
 * consumers (side docks) look up by string key. The registry never
 * imports from features; registration happens in the shell's explicit
 * boot-time registration list (app-shell/registrations.ts) so the
 * set of live views is deterministic.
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

  /** All views for a side, in registration order. */
  getBySide(side: ViewSide): ViewDescriptor[] {
    return [...this.views.values()].filter((v) => v.side === side);
  }

  getAll(): ViewDescriptor[] {
    return [...this.views.values()];
  }
}

export const viewRegistry = new ViewRegistry();
