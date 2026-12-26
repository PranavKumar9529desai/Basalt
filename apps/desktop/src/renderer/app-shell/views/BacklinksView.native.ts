/**
 * Native app-shell orchestration for the Backlinks dock view
 * (ADR-0139 / ADR-0151). Pure controller (no React) owning the link-panel
 * pull/freeze/mention state; the legacy shell wrapper subscribes to it.
 */
import { pathWithoutExt } from "@workspace/utils/pure";
import type { BacklinkEntry, BacklinkMention } from "../../features/vault";
import { findVaultNode } from "../../features/vault";
import { getOptionalVaultPresentation } from "../../shared/app/vaultPresentation";
import { resolveActiveController } from "../../shared/actions/activeEditor";
import { openNote } from "../../shared/actions/workspaceActions";
import type {
  LinkPanelAppLike as PanelAppLike,
  LinkPanelLeafLike as PanelLeafLike,
} from "./BacklinksPanelCore";
import type { LinkPanelLeafLike } from "./BacklinksPanelCore";
import {
  DockLinkPanel,
  dockPanelQueries,
  resolveDockPanelApp,
  type DockLinkPanelState,
} from "./BacklinksLinkPanelAdapter";

export interface BacklinksPanelSnapshot {
  readonly backlinks: BacklinkEntry[];
  readonly loading: boolean;
  readonly loadError: boolean;
  readonly unlinkedMentions: BacklinkEntry[];
  readonly unlinkedExpanded: boolean;
}

const EMPTY_BACKLINKS: BacklinkEntry[] = Object.freeze([]) as unknown as BacklinkEntry[];
const INITIAL_SNAPSHOT: BacklinksPanelSnapshot = Object.freeze({
  backlinks: EMPTY_BACKLINKS,
  loading: false,
  loadError: false,
  unlinkedMentions: EMPTY_BACKLINKS,
  unlinkedExpanded: false,
});

export class BacklinksPanelController {
  private panel: DockLinkPanel<BacklinkEntry, BacklinkEntry> | null = null;
  private snapshot: BacklinksPanelSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<() => void>();
  private active = false;
  private resolvedApp: ReturnType<typeof resolveDockPanelApp> = null;
  private currentLeaf: PanelLeafLike | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): BacklinksPanelSnapshot => this.snapshot;

  start(): void {
    this.active = true;
  }

  dispose(): void {
    this.active = false;
    this.destroyPanel();
    this.snapshot = INITIAL_SNAPSHOT;
  }

  update(
    app?: PanelAppLike | null,
    leaf?: PanelLeafLike | null,
  ): void {
    if (!this.active) return;
    const nextApp = resolveDockPanelApp(app);
    const nextLeaf = leaf ?? null;
    if (nextApp === this.resolvedApp && nextLeaf === this.currentLeaf) {
      return;
    }
    this.destroyPanel();
    this.resolvedApp = nextApp;
    this.currentLeaf = nextLeaf;
    if (!nextApp) {
      this.setSnapshot(INITIAL_SNAPSHOT);
      return;
    }

    let created: DockLinkPanel<BacklinkEntry, BacklinkEntry> | null = null;
    const panel = new DockLinkPanel<BacklinkEntry, BacklinkEntry>({
      app: nextApp,
      leaf: nextLeaf as unknown as LinkPanelLeafLike | null,
      emptyRows: EMPTY_BACKLINKS,
      query: (resolvedApp, path) =>
        dockPanelQueries.getBacklinks(resolvedApp, path),
      fetchMentions: (resolvedApp, path) =>
        dockPanelQueries.getUnlinkedMentions(resolvedApp, path),
      resetUnlinkedOnTargetChange: true,
      onError: (error) =>
        console.error("[BacklinksView] get_unlinked_mentions failed:", error),
      onStateChange: (state: DockLinkPanelState<BacklinkEntry>) => {
        if (!this.active || this.panel !== created) return;
        this.setSnapshot({
          backlinks: state.rows,
          loading: state.loading,
          loadError: state.loadError,
          unlinkedMentions: state.unlinkedMentions,
          unlinkedExpanded: state.unlinkedExpanded,
        });
      },
    });
    created = panel;
    this.panel = panel;
    panel.start();
  }

  toggleUnlinked = (): void => {
    if (this.panel) {
      this.panel.toggleUnlinked();
      return;
    }
    this.setSnapshot({
      ...this.snapshot,
      unlinkedExpanded: !this.snapshot.unlinkedExpanded,
    });
  };

  handleOpenNote = (path: string, line?: number): void => {
    if (line === undefined) void openNote(path);
    else void openNote(path, line);
  };

  handleLinkMention = async (
    path: string,
    mention: BacklinkMention,
  ): Promise<boolean> => {
    const panel = this.panel;
    if (!panel) return false;
    const targetPath = panel.getState().targetPath;
    if (!targetPath || !mention.matchText) return false;
    const controller = resolveActiveController();
    if (!controller) return false;
    const treeIndex =
      getOptionalVaultPresentation()?.vaultTree.store.getState().treeIndex;
    const candidate = findVaultNode(targetPath, treeIndex);
    const target = candidate?.kind === "file" ? candidate : undefined;
    if (!target) return false;

    const linked = controller.linkMention(
      path,
      mention.line,
      mention.matchText,
      pathWithoutExt(target.path),
      mention.startColumn,
      mention.endColumn,
    );
    if (controller.activeTab()?.path !== path) {
      void openNote(path, mention.line);
    }
    if (!(await linked)) return false;

    panel.setMentions(
      panel
        .getState()
        .unlinkedMentions.map((entry) =>
          entry.path === path
            ? {
                ...entry,
                mentions: entry.mentions.filter(
                  (candidateMention) => candidateMention.line !== mention.line,
                ),
              }
            : entry,
        )
        .filter((entry) => entry.mentions.length > 0),
    );
    return true;
  };

  private destroyPanel(): void {
    this.panel?.dispose();
    this.panel = null;
    this.resolvedApp = null;
    this.currentLeaf = null;
  }

  private setSnapshot(next: BacklinksPanelSnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}
