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

function shouldRenderHeader(leaf: WorkspaceLeaf): boolean {
  if (leaf.isInSidedock()) return false;
  if (leaf.viewType === "empty") return false;
  const path = typeof leaf.state.path === "string" ? leaf.state.path : "";
  return !path.startsWith("folder://");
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
    const liveLeaves = new Map<string, WorkspaceLeaf>();
    for (const leaf of this.workspace.getAllLeaves()) {
      liveLeaves.set(leaf.id, leaf);
    }

    for (const [leafId, mounted] of Array.from(this.headers)) {
      if (liveLeaves.get(leafId) !== mounted.leaf || !shouldRenderHeader(mounted.leaf)) {
        this.disposeHeader(leafId);
      }
    }

    for (const leaf of liveLeaves.values()) {
      if (!shouldRenderHeader(leaf)) continue;
      const existing = this.headers.get(leaf.id);
      if (existing) {
        this.updateHeader(existing, leaf);
      } else {
        this.mountHeader(leaf);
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

  private descriptorOptions(leaf: WorkspaceLeaf) {
    const descriptor = this.app.views.get(leaf.viewType);
    return {
      headerKey: headerKeyFor(leaf),
      viewName: descriptor?.name ?? descriptor?.title,
      canRename: Boolean(descriptor?.canRename),
      canToggleMode: Boolean(descriptor?.canToggleMode),
      renameNote: this.renameNote,
      onRevealFolder: this.onRevealFolder,
    };
  }

  private mountHeader(leaf: WorkspaceLeaf): void {
    const handle = mountLeafHeader({
      leaf,
      workspace: this.workspace,
      ...this.descriptorOptions(leaf),
    });
    leaf.viewHeaderEl.appendChild(handle.element);
    const stateSubscription = leaf.onDidChangeState(() => {
      if (!this.disposed) this.sync();
    });
    this.headers.set(leaf.id, { leaf, handle, stateSubscription });
  }

  private updateHeader(mounted: MountedHeader, leaf: WorkspaceLeaf): void {
    mounted.handle.update({
      leaf,
      workspace: this.workspace,
      ...this.descriptorOptions(leaf),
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
