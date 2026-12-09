import { basename, Emitter, type Event, type IDisposable } from "@workspace/utils";
import {
 type AssociationMap,
 type EntryFacts,
 type Route,
 type ViewDescriptor,
 type ViewPlacement,
 type ViewPriority,
 type ViewSide,
} from "../types";

const PRIORITY_RANK: Record<ViewPriority, number> = { option: 0, builtin: 1, default: 2 };

/**
 * ViewRegistry — central authoritative registry of workbench views.
 * Unifies dock panels and central editor tab panes into one registration surface.
 */
export class ViewRegistry {
  private views = new Map<string, ViewDescriptor>();
  private _onDidChange: Emitter<void> | null = null;

  // Built lazily: the module-level `viewRegistry` is constructed while shared
  // chunks are still initializing, and `new Emitter()` on an uninitialized
  // binding throws in a bundled cycle.
  private emitter(): Emitter<void> {
    return (this._onDidChange ??= new Emitter<void>());
  }

  /** Event fired whenever views are registered or unregistered. */
  readonly onDidChange: Event<void> = (listener) => this.emitter().event(listener);

  subscribe(listener: () => void): () => void {
    const sub = this.emitter().event(listener);
    return () => sub.dispose();
  }

  private notify(): void {
    this.emitter().fire();
  }

  register(view: ViewDescriptor): IDisposable {
    if (this.views.has(view.type)) {
      console.warn(`View "${view.type}" is already registered. Overwriting.`);
    }
    this.views.set(view.type, view);
    this.notify();
    return {
      dispose: () => this.unregister(view.type),
    };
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


  /**
   * Normalized file extensions claimed by plugin-registered views (ADR-0129):
   * trimmed, leading dots dropped, lowercased, deduplicated, sorted — the
   * same normalization the core endpoint applies. Built-in views excluded;
   * they are already in the core format table.
   */
  pluginLeafExtensions(): string[] {
    const extensions = new Set<string>();
    for (const view of this.views.values()) {
      if (view.pluginId === undefined || !view.extensions) continue;
      for (const ext of view.extensions) {
        const normalized = ext.trim().replace(/^\.+/, "").toLowerCase();
        if (normalized) extensions.add(normalized);
      }
    }
    return [...extensions].sort();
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

  /**
   * Route a path to exactly one outcome: a registered view, or the OS.
   * Association > priority among eligible extension claims > system.
   */
  resolve(path: string, facts: EntryFacts, associations: AssociationMap = {}): Route {
    const associated = this.associatedType(path, associations);
    if (associated) return { kind: "view", type: associated };
    // Rust's content-derived document surface beats extension claims (marker-embedded kanban/calendar `.md`).
    if (facts.document && this.views.has(facts.document)) return { kind: "view", type: facts.document };

    const lower = path.toLowerCase();
    const candidates: { type: string; rank: number; len: number }[] = [];
    for (const view of this.views.values()) {
      if (!view.extensions) continue;
      // Plugins own their file semantics; core views must match the content.
      const eligible = view.pluginId !== undefined || view.dataMode === facts.content;
      if (!eligible) continue;
      let matched = 0;
      for (const ext of view.extensions) {
        if (lower.endsWith(ext.toLowerCase())) matched = Math.max(matched, ext.length);
      }
      if (matched === 0) continue;
      candidates.push({ type: view.type, rank: PRIORITY_RANK[view.priority ?? "builtin"], len: matched });
    }
    candidates.sort(
      (a, b) => b.rank - a.rank || b.len - a.len || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0),
    );
    const best = candidates[0];
    return best ? { kind: "view", type: best.type } : { kind: "system" };
  }

  /** Winning association (longest pattern, then ascending) if its view is registered. */
  private associatedType(path: string, associations: AssociationMap): string | null {
    const lower = path.toLowerCase();
    const name = basename(path);
    let winner: { pattern: string; type: string } | null = null;
    for (const [pattern, type] of Object.entries(associations)) {
      const matches = pattern.startsWith("*.")
        ? lower.endsWith(pattern.slice(1).toLowerCase())
        : pattern === path || pattern === name;
      if (!matches) continue;
      if (
        !winner ||
        pattern.length > winner.pattern.length ||
        (pattern.length === winner.pattern.length && pattern < winner.pattern)
      ) {
        winner = { pattern, type };
      }
    }
    return winner && this.views.has(winner.type) ? winner.type : null;
  }
}

export const viewRegistry = new ViewRegistry();
