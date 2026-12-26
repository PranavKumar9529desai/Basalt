/**
 * Native app-shell orchestration for the Outgoing Links dock view
 * (ADR-0139 / ADR-0151). Pure controller (no React) owning the link-panel
 * pull/freeze/mention state and link actions; the legacy shell wrapper
 * subscribes to it.
 */
import { pathWithoutExt } from "@workspace/utils/pure";
import type {
  OutgoingLinkEntry,
  OutgoingUnlinkedMatch,
} from "../../features/vault";
import { resolveActiveController } from "../../shared/actions/activeEditor";
import {
  createNoteFromQuery,
  openNote,
} from "../../shared/actions/workspaceActions";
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

export interface OutgoingPanelSnapshot {
  readonly links: OutgoingLinkEntry[];
  readonly loading: boolean;
  readonly loadError: boolean;
  readonly unlinkedMentions: OutgoingUnlinkedMatch[];
  readonly unlinkedExpanded: boolean;
  readonly targetPath: string | null;
}

const EMPTY_LINKS: OutgoingLinkEntry[] = Object.freeze([]) as unknown as OutgoingLinkEntry[];
const EMPTY_MATCHES: OutgoingUnlinkedMatch[] = Object.freeze([]) as unknown as OutgoingUnlinkedMatch[];
const INITIAL_SNAPSHOT: OutgoingPanelSnapshot = Object.freeze({
  links: EMPTY_LINKS,
  loading: false,
  loadError: false,
  unlinkedMentions: EMPTY_MATCHES,
  unlinkedExpanded: false,
  targetPath: null,
});

export class OutgoingPanelController {
  private panel: DockLinkPanel<
    OutgoingLinkEntry,
    OutgoingUnlinkedMatch
  > | null = null;
  private snapshot: OutgoingPanelSnapshot = INITIAL_SNAPSHOT;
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

  getSnapshot = (): OutgoingPanelSnapshot => this.snapshot;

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

    let created: DockLinkPanel<
      OutgoingLinkEntry,
      OutgoingUnlinkedMatch
    > | null = null;
    const panel = new DockLinkPanel<
      OutgoingLinkEntry,
      OutgoingUnlinkedMatch
    >({
      app: nextApp,
      leaf: nextLeaf as unknown as LinkPanelLeafLike | null,
      emptyRows: EMPTY_LINKS,
      query: (resolvedApp, path) =>
        dockPanelQueries.getOutgoingLinks(resolvedApp, path),
      fetchMentions: (resolvedApp, path) =>
        dockPanelQueries.getOutgoingUnlinkedMentions(resolvedApp, path),
      resetUnlinkedOnTargetChange: false,
      onError: (error) =>
        console.error(
          "[OutgoingLinksView] get_outgoing_unlinked_mentions failed:",
          error,
        ),
      onStateChange: (
        state: DockLinkPanelState<
          OutgoingLinkEntry,
          OutgoingUnlinkedMatch
        >,
      ) => {
        if (!this.active || this.panel !== created) return;
        this.setSnapshot({
          links: state.rows,
          loading: state.loading,
          loadError: state.loadError,
          unlinkedMentions: state.unlinkedMentions,
          unlinkedExpanded: state.unlinkedExpanded,
          targetPath: state.targetPath,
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

  handleOpenLink = async (
    entry: OutgoingLinkEntry,
  ): Promise<boolean> => {
    if (entry.resolvedPath) {
      void openNote(entry.resolvedPath, entry.targetLine ?? undefined);
      return true;
    }
    // Unresolved target: Obsidian parity — create the note, then open it.
    // The source note scopes relative targets and same-folder creation.
    return createNoteFromQuery(entry.rawTarget, {
      sourcePath: this.snapshot.targetPath ?? undefined,
    });
  };

  handleOpenMatch = (match: OutgoingUnlinkedMatch): void => {
    if (this.snapshot.targetPath) {
      void openNote(this.snapshot.targetPath, match.line);
    }
  };

  handleLinkMatch = async (
    match: OutgoingUnlinkedMatch,
    file: string,
  ): Promise<boolean> => {
    const panel = this.panel;
    if (!panel) return false;
    const targetPath = panel.getState().targetPath;
    if (!targetPath || !match.matchText) return false;
    const controller = resolveActiveController();
    if (!controller) return false;

    const linked = controller.linkMention(
      targetPath,
      match.line,
      match.matchText,
      pathWithoutExt(file),
      match.startColumn,
      match.endColumn,
    );
    if (controller.activeTab()?.path !== targetPath) {
      void openNote(targetPath, match.line);
    }
    if (!(await linked)) return false;

    panel.setMentions(
      panel
        .getState()
        .unlinkedMentions.filter(
          (entry) =>
            !(
              entry.line === match.line &&
              entry.startColumn === match.startColumn
            ),
        ),
    );
    return true;
  };

  private destroyPanel(): void {
    this.panel?.dispose();
    this.panel = null;
    this.resolvedApp = null;
    this.currentLeaf = null;
  }

  private setSnapshot(next: OutgoingPanelSnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}
