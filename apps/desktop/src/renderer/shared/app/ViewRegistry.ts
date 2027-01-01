import { resolveIconName } from "@workspace/icons";
import {
  basename,
  extensionOf,
  type Event,
  type IDisposable,
} from "@workspace/utils/pure";
import type {
  AssociationMap,
  BasaltViewDescriptor,
  EntryFacts,
  Route,
  ViewFactory,
  ViewPlacement,
  ViewPriority,
  ViewSide,
} from "@workspace/app-api";
import type { ViewDescriptor, ViewDescriptorInput } from "./types";

export type RegisteredViewInput = ViewDescriptorInput & {
  createView?: ViewFactory;
};

export type RegisteredViewDescriptor = ViewDescriptor & {
  createView?: ViewFactory;
};

const PRIORITY_RANK: Record<ViewPriority, number> = Object.freeze({
  option: 0,
  builtin: 1,
  default: 2,
});

const DOCUMENT_ICON_BY_EXTENSION: Readonly<Record<string, string>> =
  Object.freeze({
    pdf: "file-pdf",
    doc: "file-word",
    docx: "file-word",
    odt: "file-word",
    pptx: "presentation",
    odp: "presentation",
    xlsx: "file-spreadsheet",
    ods: "file-spreadsheet",
  });

const DEFAULT_FILE_ICON = "file-text";

/**
 * Tool views outside navigation: focusing one leaves the active note
 * target alone. Every other registered type (notes, canvas, graph, bases,
 * …) navigates by default; an explicit `navigation` decides.
 */
const NON_NAVIGATION_TYPES: readonly string[] = Object.freeze([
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
  "recent-files",
  "editor-lens",
  "empty",
]);

export function defaultNavigationFor(type: string): boolean {
  return !NON_NAVIGATION_TYPES.includes(type);
}

function resolve(input: RegisteredViewInput): RegisteredViewDescriptor {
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
  private views = new Map<string, RegisteredViewDescriptor>();
  private listeners = new Set<() => void>();

  register(input: RegisteredViewInput | BasaltViewDescriptor): IDisposable {
    const descriptor = resolve(input as RegisteredViewInput);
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

  get(type: string): RegisteredViewDescriptor | undefined {
    return this.views.get(type);
  }

  has(type: string): boolean {
    return this.views.has(type);
  }

  getAll(): RegisteredViewDescriptor[] {
    return [...this.views.values()];
  }

  /** All views for a side dock, in registration order. */
  getBySide(side: ViewSide): RegisteredViewDescriptor[] {
    return [...this.views.values()].filter((v) => v.side === side);
  }

  /** All views matching a placement constraint ("dock", "pane", or "both"). */
  getByPlacement(placement: ViewPlacement): RegisteredViewDescriptor[] {
    return [...this.views.values()].filter(
      (v) =>
        (v.placement ?? "both") === placement ||
        (v.placement ?? "both") === "both",
    );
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
    if (changed) this.notify();
  }

  /**
   * Normalized file extensions claimed by plugin-registered views (ADR-0129):
   * trimmed, leading dots dropped, lowercased, deduplicated, sorted.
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

  /**
   * Route a path to exactly one outcome: a registered view, or the OS.
   * Association > priority among eligible extension claims > system.
   */
  resolve(
    path: string,
    facts: EntryFacts,
    associations: AssociationMap = {},
  ): Route {
    const associated = this.associatedType(path, associations);
    if (associated) return { kind: "view", type: associated };
    if (facts.document && this.views.has(facts.document)) {
      return { kind: "view", type: facts.document };
    }

    const lower = path.toLowerCase();
    const candidates: { type: string; rank: number; len: number }[] = [];
    for (const view of this.views.values()) {
      if (!view.extensions) continue;
      const eligible =
        view.pluginId !== undefined || view.dataMode === facts.content;
      if (!eligible) continue;
      let matched = 0;
      for (const ext of view.extensions) {
        if (lower.endsWith(ext.toLowerCase())) {
          matched = Math.max(matched, ext.length);
        }
      }
      if (matched === 0) continue;
      candidates.push({
        type: view.type,
        rank: PRIORITY_RANK[view.priority ?? "builtin"],
        len: matched,
      });
    }
    candidates.sort(
      (a, b) =>
        b.rank - a.rank ||
        b.len - a.len ||
        (a.type < b.type ? -1 : a.type > b.type ? 1 : 0),
    );
    const best = candidates[0];
    return best ? { kind: "view", type: best.type } : { kind: "system" };
  }

  private associatedType(
    path: string,
    associations: AssociationMap,
  ): string | null {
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

  /** Whether focusing this view type takes the active note target. */
  isNavigation(type: string): boolean {
    return this.views.get(type)?.navigation ?? defaultNavigationFor(type);
  }

  /** Whether the registered descriptor provides a native `BasaltView` factory. */
  isNative(type: string): boolean {
    return typeof this.views.get(type)?.createView === "function";
  }

  /** Canonical glyph name registered for this view type. */
  getIcon(type: string): string | undefined {
    return this.views.get(type)?.glyph;
  }

  /**
   * Canonical glyph name for a vault entry: indexed leafKind first, then
   * document-type extension, then the registered view for the path.
   */
  getIconForPath(path: string, leafKind?: string | null): string {
    const explicitKind = leafKind && leafKind !== "markdown" ? leafKind : null;
    const documentName =
      explicitKind == null
        ? DOCUMENT_ICON_BY_EXTENSION[extensionOf(path)]
        : undefined;
    const viewType = explicitKind ?? this.viewTypeForPath(path) ?? "markdown";
    return (
      resolveIconName(documentName) ??
      resolveIconName(this.views.get(viewType)?.glyph) ??
      DEFAULT_FILE_ICON
    );
  }

  /** Resolved title registered for this view type. */
  getTitle(type: string): string | undefined {
    return this.views.get(type)?.title;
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

  readonly onDidChange: Event<void> = (listener) => ({
    dispose: this.subscribe(listener),
  });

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
