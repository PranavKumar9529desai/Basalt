import type { IDisposable } from "@workspace/utils";
import type { ViewDescriptor, ViewDescriptorInput } from "./types";

/**
 * Tool views outside navigation: focusing one leaves the active note
 * target alone. Every other registered type (notes, canvas, graph, bases,
 * assets, …) navigates by default; an explicit `navigation` decides.
 */
const NON_NAVIGATION_TYPES: ReadonlySet<string> = new Set([
  "file-explorer",
  "backlinks",
  "outgoing-links",
  "outline",
  "daily-calendar",
  "tags",
  "tag-wrangler",
  "bookmarks",
  "search",
  "explorer",
]);

export function defaultNavigationFor(type: string): boolean {
  return !NON_NAVIGATION_TYPES.has(type);
}

function resolve(input: ViewDescriptorInput): ViewDescriptor {
  const title = input.title ?? input.name ?? input.type;
  return {
    ...input,
    title,
    name: title,
    navigation: input.navigation ?? defaultNavigationFor(input.type),
  };
}

/**
 * Unified registry behind `app.views`. One descriptor per view type covers
 * main panes and both docks; registration returns a disposable handle and
 * `dispose()` drops every registration deterministically.
 */
export class ViewRegistry {
  private views = new Map<string, ViewDescriptor>();
  private listeners = new Set<() => void>();

  register(input: ViewDescriptorInput): IDisposable {
    const descriptor = resolve(input);
    this.views.set(descriptor.type, descriptor);
    this.notify();
    return {
      dispose: () => {
        if (this.views.get(descriptor.type) === descriptor) {
          this.unregister(descriptor.type);
        }
      },
    };
  }

  unregister(type: string): void {
    if (this.views.delete(type)) this.notify();
  }

  get(type: string): ViewDescriptor | undefined {
    return this.views.get(type);
  }

  has(type: string): boolean {
    return this.views.has(type);
  }

  getAll(): ViewDescriptor[] {
    return [...this.views.values()];
  }

  /** Whether focusing this view type takes the active note target. */
  isNavigation(type: string): boolean | undefined {
    return this.views.get(type)?.navigation;
  }

  /**
   * Resolve a path to a registered view type: the longest matching claimed
   * extension wins, mirroring the canonical registry's rule.
   */
  viewTypeForPath(path: string): string | null {
    const lower = path.toLowerCase();
    let best: { type: string; len: number } | null = null;
    for (const view of this.views.values()) {
      for (const ext of view.extensions ?? []) {
        if (
          lower.endsWith(ext.toLowerCase()) &&
          (!best || ext.length > best.len)
        ) {
          best = { type: view.type, len: ext.length };
        }
      }
    }
    return best?.type ?? null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.views.clear();
    this.listeners.clear();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) listener();
  }
}
