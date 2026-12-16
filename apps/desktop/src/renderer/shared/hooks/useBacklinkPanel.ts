/**
 * Backlink panel data — the cross-feature orchestration behind the Backlinks
 * dock view.
 *
 * Lives in `shared/` (not `app-shell/`) because it couples three features:
 * the tabs layout (is this panel actually on screen?), the active note, and
 * the backlink queries. The shell view stays a thin renderer.
 *
 * Pull-on-visible-view (ADR-0139): rows are pulled from the hub endpoint tables only
 * while the hosting leaf is visible; vault invalidations while hidden mark
 * the panel stale and fetch nothing (`useVisiblePathQuery`, via the shared
 * link-panel core in `useLinkPanel`).
 */
import { useEffect, useState } from "react";
import type { BacklinkEntry, BacklinkMention } from "../../features/vault";
import { useVaultTreeStore } from "../../features/vault";
import { useBacklinkMentions } from "./useBacklinkMentions";
import {
  panelQueries,
  useLinkPanelCore,
  type PanelAppLike,
  type PanelLeafLike,
} from "./useLinkPanel";
import { openNote } from "../actions/workspaceActions";

export type { PanelAppLike, PanelLeafLike } from "./useLinkPanel";

const NO_BACKLINKS: BacklinkEntry[] = [];

export interface BacklinkPanel {
  backlinks: BacklinkEntry[];
  loading: boolean;
  loadError: boolean;
  unlinkedMentions: BacklinkEntry[];
  unlinkedExpanded: boolean;
  toggleUnlinked: () => void;
  onLinkMention: (path: string, mention: BacklinkMention) => Promise<boolean>;
}

export function useBacklinkPanel(
  leaf?: PanelLeafLike | null,
  app?: PanelAppLike | null,
): BacklinkPanel {
  const treeNodes = useVaultTreeStore((s) => s.treeNodes);
  const core = useLinkPanelCore<BacklinkEntry>({
    leaf,
    app,
    emptyRows: NO_BACKLINKS,
    query: (resolvedApp, path) => panelQueries.getBacklinks(resolvedApp, path),
  });

  // The backlinks unlinked accordion collapses on note switch (the outgoing
  // pane-level accordion is the documented exception, kept in its panel).
  const [unlinkedExpanded, setUnlinkedExpanded] = useState(false);
  useEffect(() => {
    setUnlinkedExpanded(false);
  }, [core.targetPath]);

  const { unlinkedMentions, onLinkMention } = useBacklinkMentions({
    targetPath: core.targetPath,
    treeNodes,
    openNote,
    app: core.app,
    // Lazy scan: only while expanded and visible, re-run after each fresh
    // backlinks pull (`core.revision`) through the shared scan hook.
    enabled: core.visible && unlinkedExpanded,
    revision: core.revision,
  });

  return {
    backlinks: core.rows,
    loading: core.loading,
    loadError: core.loadError,
    unlinkedMentions,
    unlinkedExpanded,
    toggleUnlinked: () => setUnlinkedExpanded((prev) => !prev),
    onLinkMention,
  };
}
