/**
 * Native app-shell orchestration for the Bookmarks dock view
 * (ADR-0139 / ADR-0151). Pure controller tracking leaf visibility, the
 * workspace active note, and the dock search action, without React.
 */
import type { Workspace, WorkspaceLeaf } from "../../features/workspace";
import type { App } from "../../shared/app";
import { getAppRuntime } from "../../shared/actions/appRuntimeRef";
import { openDockView } from "../../shared/actions/workspaceLeaves";

export interface BookmarksViewProps {
  /** Explicit hub prop the registry wrapper passes to every view. */
  app?: App;
  leaf?: WorkspaceLeaf | null;
}

export interface BookmarksViewSnapshot {
  readonly activePath: string | null;
}

const INITIAL_SNAPSHOT: BookmarksViewSnapshot = Object.freeze({
  activePath: null,
});

interface NoteEventSource {
  on(topic: "workspace:active-note-changed", listener: () => void): unknown;
}

interface VisibilityLeafLike {
  isVisible(): boolean;
  onDidChangeVisibility?: (listener: () => void) => unknown;
  onVisibilityChange?: (listener: () => void) => unknown;
}

function normalizeUnsubscribe(result: unknown): () => void {
  if (typeof result === "function") return result as () => void;
  if (
    result !== null &&
    typeof result === "object" &&
    "dispose" in result &&
    typeof (result as { dispose: unknown }).dispose === "function"
  ) {
    return () => (result as { dispose: () => void }).dispose();
  }
  return () => {};
}

function subscribeLeafVisibility(
  leaf: VisibilityLeafLike | null,
  listener: () => void,
): () => void {
  if (!leaf) return () => {};
  if (typeof leaf.onDidChangeVisibility === "function") {
    return normalizeUnsubscribe(leaf.onDidChangeVisibility(listener));
  }
  if (typeof leaf.onVisibilityChange === "function") {
    return normalizeUnsubscribe(leaf.onVisibilityChange(listener));
  }
  return () => {};
}

function resolveApp(app: App | undefined): App | null {
  return app ?? getAppRuntime()?.app ?? null;
}

function resolveActivePath(app: App | null): string | null {
  const runtime = getAppRuntime();
  if (runtime) return runtime.workspace.getActiveNote()?.path ?? null;
  const workspace = (
    app as unknown as {
      workspace?: { getActiveNote?: () => { path: string } | null } | null;
    } | null
  )?.workspace;
  return workspace?.getActiveNote?.()?.path ?? null;
}

export class BookmarksDockController {
  private snapshot: BookmarksViewSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<() => void>();
  private active = false;
  private currentApp: App | null = null;
  private currentLeaf: WorkspaceLeaf | null = null;
  private visible = true;
  private activeNoteOff: (() => void) | null = null;
  private visibilityOff: (() => void) | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): BookmarksViewSnapshot => this.snapshot;

  start(): void {
    this.active = true;
  }

  dispose(): void {
    this.active = false;
    this.unbindActiveNote();
    this.visibilityOff?.();
    this.visibilityOff = null;
    this.currentApp = null;
    this.currentLeaf = null;
    this.visible = true;
    this.snapshot = INITIAL_SNAPSHOT;
  }

  update(app?: App, leaf?: WorkspaceLeaf | null): void {
    if (!this.active) return;
    const nextApp = resolveApp(app);
    const nextLeaf = leaf ?? null;
    if (nextApp === this.currentApp && nextLeaf === this.currentLeaf) {
      return;
    }
    const leafChanged = nextLeaf !== this.currentLeaf;
    this.currentApp = nextApp;
    this.currentLeaf = nextLeaf;
    if (leafChanged) {
      this.bindVisibility();
    } else {
      this.applyVisibility();
    }
  }

  openSearch = (query: string): void => {
    const app = this.currentApp;
    if (!app?.search) return;
    const workspace =
      (app.workspace as Workspace | undefined) ?? getAppRuntime()?.workspace;
    if (!workspace) return;
    openDockView(workspace, "left", "search");
    app.search.getState().setDockSearchQuery(query);
    void app.search.getState().runDockSearch(query);
  };

  private bindVisibility(): void {
    this.visibilityOff?.();
    this.visibilityOff = null;
    this.visible = this.currentLeaf
      ? this.currentLeaf.isVisible()
      : true;
    if (this.currentLeaf) {
      const leaf = this.currentLeaf as unknown as VisibilityLeafLike;
      this.visibilityOff = subscribeLeafVisibility(leaf, () => {
        if (!this.active) return;
        const next = this.currentLeaf
          ? this.currentLeaf.isVisible()
          : true;
        if (next === this.visible) return;
        this.visible = next;
        this.applyVisibility();
      });
    }
    this.applyVisibility();
  }

  private applyVisibility(): void {
    if (!this.active) return;
    if (!this.visible) {
      this.unbindActiveNote();
      this.setActivePath(null);
      return;
    }
    this.setActivePath(resolveActivePath(this.currentApp));
    this.bindActiveNote();
  }

  private bindActiveNote(): void {
    this.unbindActiveNote();
    if (!this.active || !this.visible) return;
    const events = (getAppRuntime()?.app?.events ??
      this.currentApp?.events) as unknown as NoteEventSource | undefined;
    if (!events) return;
    const off = events.on("workspace:active-note-changed", () => {
      if (!this.active || !this.visible) return;
      this.setActivePath(resolveActivePath(this.currentApp));
    });
    this.activeNoteOff = normalizeUnsubscribe(off);
  }

  private unbindActiveNote(): void {
    this.activeNoteOff?.();
    this.activeNoteOff = null;
  }

  private setActivePath(next: string | null): void {
    if (next === this.snapshot.activePath) return;
    this.snapshot = { activePath: next };
    for (const listener of this.listeners) listener();
  }
}
