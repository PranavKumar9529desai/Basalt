/**
 * Native per-leaf header host (ADR-0149 / ADR-0151). Mounts the vanilla
 * `mountLeafHeader` controller into each eligible leaf's `.view-header` and
 * keeps its descriptor-derived capabilities in sync with the live workspace.
 */
import type { AppHub, RenameResult } from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import type { Workspace, WorkspaceLeaf } from "../features/workspace";
import {
  renameTabNote,
  revealFolder,
} from "../shared/actions/workspaceActions";
import {
  mountLeafHeader,
  type LeafHeaderHandle,
} from "../shared/components/leafHeaderController";

export interface LeafHeaderHostOptions {
  readonly app: AppHub;
  readonly workspace: Workspace;
  readonly renameNote?: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  readonly onRevealFolder?: (relPath: string) => void;
}

interface MountedHeader {
  readonly leaf: WorkspaceLeaf;
  readonly handle: LeafHeaderHandle;
  readonly stateSubscription: { dispose(): void };
}

type LeafHeaderMode = "standard" | "overlay" | "hidden";
type LeafSurface = "editor" | "canvas";

function resolveHeaderMode(leaf: WorkspaceLeaf, app: AppHub): LeafHeaderMode {
  if (leaf.isInSidedock()) return "hidden";
  if (leaf.viewType === "empty") return "hidden";
  const path = typeof leaf.state.path === "string" ? leaf.state.path : "";
  if (path.startsWith("folder://")) return "hidden";
  return app.views.get(leaf.viewType)?.headerMode ?? "standard";
}

function resolveLeafSurface(leaf: WorkspaceLeaf, app: AppHub): LeafSurface {
  return app.views.get(leaf.viewType)?.leafSurface ?? "editor";
}

function headerKeyFor(leaf: WorkspaceLeaf): string {
  return `${leaf.viewType}|${leaf.stateVersion}`;
}

export class LeafHeaderHost {
  private readonly app: AppHub;
  private readonly workspace: Workspace;
  private readonly renameNote: LeafHeaderHostOptions["renameNote"];
  private readonly onRevealFolder: LeafHeaderHostOptions["onRevealFolder"];
  private readonly hostDisposables = new DisposableStore();
  private readonly headers = new Map<string, MountedHeader>();
  private disposed = false;

  constructor(options: LeafHeaderHostOptions) {
    this.app = options.app;
    this.workspace = options.workspace;
    this.renameNote = options.renameNote ?? renameTabNote;
    this.onRevealFolder = options.onRevealFolder ?? revealFolder;

    this.hostDisposables.add(
      this.app.events.on("workspace:leaves-changed", () => this.sync()),
    );
    this.hostDisposables.add(
      this.app.events.on("workspace:layout-changed", () => this.sync()),
    );
    this.hostDisposables.add(
      this.app.events.on("workspace:active-leaf-changed", () => this.sync()),
    );
    this.hostDisposables.add(this.app.views.onDidChange(() => this.sync()));
    this.sync();
  }

  get mountedCount(): number {
    return this.headers.size;
  }

  isMounted(leafId: string): boolean {
    return this.headers.has(leafId);
  }

  sync(): void {
    if (this.disposed) return;
    const liveLeaves = new Map<string, { leaf: WorkspaceLeaf; mode: LeafHeaderMode }>();
    for (const leaf of this.workspace.getAllLeaves()) {
      const mode = resolveHeaderMode(leaf, this.app);
      const surface = resolveLeafSurface(leaf, this.app);
      leaf.containerEl.dataset.leafHeader = mode;
      leaf.containerEl.dataset.leafSurface = surface;
      leaf.tabHeaderEl.dataset.leafSurface = surface;
      liveLeaves.set(leaf.id, { leaf, mode });
    }

    for (const [leafId, mounted] of Array.from(this.headers)) {
      const live = liveLeaves.get(leafId);
      if (!live || live.leaf !== mounted.leaf || live.mode === "hidden") {
        this.disposeHeader(leafId);
      }
    }

    for (const { leaf, mode } of liveLeaves.values()) {
      if (mode === "hidden") continue;
      const existing = this.headers.get(leaf.id);
      if (existing) {
        this.updateHeader(existing, leaf, mode);
      } else {
        this.mountHeader(leaf, mode);
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const leafId of Array.from(this.headers.keys())) {
      this.disposeHeader(leafId);
    }
    this.hostDisposables.dispose();
  }

  private descriptorOptions(leaf: WorkspaceLeaf, mode: LeafHeaderMode) {
    const descriptor = this.app.views.get(leaf.viewType);
    return {
      headerKey: headerKeyFor(leaf),
      headerMode: mode === "overlay" ? ("overlay" as const) : ("standard" as const),
      viewName: descriptor?.name ?? descriptor?.title,
      canRename: Boolean(descriptor?.canRename),
      canToggleMode: Boolean(descriptor?.canToggleMode),
      renameNote: this.renameNote,
      onRevealFolder: this.onRevealFolder,
    };
  }

  private mountHeader(leaf: WorkspaceLeaf, mode: LeafHeaderMode): void {
    const handle = mountLeafHeader({
      leaf,
      workspace: this.workspace,
      ...this.descriptorOptions(leaf, mode),
    });
    leaf.viewHeaderEl.appendChild(handle.element);
    const stateSubscription = leaf.onDidChangeState(() => {
      if (!this.disposed) this.sync();
    });
    this.headers.set(leaf.id, { leaf, handle, stateSubscription });
  }

  private updateHeader(
    mounted: MountedHeader,
    leaf: WorkspaceLeaf,
    mode: LeafHeaderMode,
  ): void {
    mounted.handle.update({
      leaf,
      workspace: this.workspace,
      ...this.descriptorOptions(leaf, mode),
    });
  }

  private disposeHeader(leafId: string): void {
    const mounted = this.headers.get(leafId);
    if (!mounted) return;
    this.headers.delete(leafId);
    mounted.stateSubscription.dispose();
    mounted.handle.destroy();
  }
}
