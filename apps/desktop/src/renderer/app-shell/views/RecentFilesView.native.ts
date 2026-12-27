import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import { getAppRuntime } from "../../shared/actions/appRuntimeRef";
import {
  mountDockRecentFiles,
  type DockRecentFilesHandle,
  type RecentFilesViewsLike,
} from "./DockRecentFiles.native";

interface LeafVisibilityLike {
  isVisible(): boolean;
  onDidChangeVisibility?: (listener: () => void) => unknown;
}

interface RecentsLike {
  readonly paths: readonly string[];
  subscribe(listener: () => void): unknown;
  clearRecents(): void;
  removeRecent(path: string): void;
}

interface EventsLike {
  on(topic: string, listener: (payload?: unknown) => void): unknown;
}

interface WorkspaceLike {
  getActiveNote?: () => { path?: string | null } | null;
  readonly activeLeaf?: { readonly state?: { readonly path?: unknown } } | null;
}

export interface RecentFilesAppLike {
  readonly recents?: RecentsLike | null;
  readonly events?: EventsLike | null;
  readonly workspace?: unknown;
}

export interface MountRecentFilesViewOptions {
  leaf?: LeafVisibilityLike | null;
  app?: RecentFilesAppLike | null;
  onOpenNote?: (path: string) => unknown;
  views?: RecentFilesViewsLike | null;
}

export interface RecentFilesViewHandle {
  destroy(): void;
}

function asCleanup(result: unknown): (() => void) | null {
  if (typeof result === "function") return result as () => void;
  if (
    result &&
    typeof result === "object" &&
    "dispose" in result &&
    typeof (result as { dispose: unknown }).dispose === "function"
  ) {
    return () => (result as { dispose: () => void }).dispose();
  }
  return null;
}

function readWorkspace(app: RecentFilesAppLike | null | undefined): WorkspaceLike | null {
  const provided = app?.workspace as WorkspaceLike | null | undefined;
  if (provided) return provided;
  return (
    (getAppRuntime()?.workspace as unknown as WorkspaceLike | undefined) ??
    null
  );
}

function readActivePath(app: RecentFilesAppLike | null | undefined): string | null {
  const workspace = readWorkspace(app);
  if (workspace && typeof workspace.getActiveNote === "function") {
    return workspace.getActiveNote()?.path ?? null;
  }
  const path = workspace?.activeLeaf?.state?.path;
  return typeof path === "string" && path ? path : null;
}

function readEvents(app: RecentFilesAppLike | null | undefined): EventsLike | null {
  const provided = app?.events as EventsLike | null | undefined;
  if (provided) return provided;
  return (
    (getAppRuntime()?.app.events as unknown as EventsLike | undefined) ?? null
  );
}

function fallbackOpenNote(path: string): void {
  void import("../../shared/actions/workspaceActions").then((mod) => {
    void mod.openNote(path);
  });
}

/** Mount the native Recent files dock view into `containerEl`. */
export function mountRecentFilesView(
  containerEl: HTMLElement,
  options: MountRecentFilesViewOptions,
): RecentFilesViewHandle {
  const disposables = new DisposableStore();
  let destroyed = false;
  let visible = false;
  let dock: DockRecentFilesHandle | null = null;
  let offRecents: (() => void) | null = null;
  let offActive: (() => void) | null = null;
  let activePath: string | null = null;
  const recents = options.app?.recents ?? null;
  const openNote = options.onOpenNote ?? fallbackOpenNote;

  const host = document.createElement("div");
  host.className = "h-full min-h-0 w-full";
  containerEl.replaceChildren(host);

  const teardownSubscriptions = (): void => {
    offRecents?.();
    offRecents = null;
    offActive?.();
    offActive = null;
  };

  const clearDock = (): void => {
    teardownSubscriptions();
    dock?.destroy();
    dock = null;
    host.replaceChildren();
  };

  const refreshActivePath = (): void => {
    const next = readActivePath(options.app);
    if (next === activePath) return;
    activePath = next;
    dock?.update({ activePath });
  };

  const setupDock = (): void => {
    if (!recents) return;
    activePath = readActivePath(options.app);
    dock?.destroy();
    dock = mountDockRecentFiles(host, {
      paths: recents.paths,
      activePath,
      views: options.views ?? null,
      onOpenNote: (path) => {
        void openNote(path);
      },
      onClear: () => recents.clearRecents(),
      onRemove: (path) => recents.removeRecent(path),
    });
    const recentsCleanup = asCleanup(
      recents.subscribe(() => {
        dock?.update({ paths: recents.paths });
        refreshActivePath();
      }),
    );
    offRecents = recentsCleanup;
    const events = readEvents(options.app);
    if (events) {
      const eventCleanup = asCleanup(
        events.on("workspace:active-note-changed", () => refreshActivePath()),
      );
      offActive = eventCleanup;
    }
  };

  const applyVisibility = (): void => {
    if (destroyed) return;
    const nextVisible = options.leaf ? options.leaf.isVisible() : true;
    if (nextVisible === visible) return;
    visible = nextVisible;
    if (!visible) {
      clearDock();
      return;
    }
    setupDock();
  };

  if (options.leaf?.onDidChangeVisibility) {
    const cleanup = asCleanup(
      options.leaf.onDidChangeVisibility(() => applyVisibility()),
    );
    if (cleanup) disposables.add(cleanup);
  }

  visible = options.leaf ? options.leaf.isVisible() : true;
  if (visible) setupDock();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearDock();
      disposables.dispose();
      host.remove();
    },
  };
}

export interface CreateRecentFilesBasaltViewOptions {
  onOpenNote?: (path: string) => unknown;
  openNote?: (path: string) => unknown;
  views?: RecentFilesViewsLike | null;
}

/** Create a native `BasaltView` for the `"recent-files"` dock leaf. */
export function createRecentFilesBasaltView(
  options: CreateRecentFilesBasaltViewOptions = {},
): BasaltView {
  let handle: RecentFilesViewHandle | null = null;

  return {
    type: "recent-files",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      const app = ctx.app as unknown as RecentFilesAppLike;
      handle = mountRecentFilesView(containerEl, {
        leaf: ctx.leaf as unknown as LeafVisibilityLike,
        app: {
          recents: app.recents,
          events: app.events as unknown as EventsLike,
          workspace: app.workspace,
        },
        onOpenNote: options.onOpenNote ?? options.openNote ?? fallbackOpenNote,
        views: options.views ?? null,
      });
    },
    dispose(): void {
      handle?.destroy();
      handle = null;
    },
  };
}
