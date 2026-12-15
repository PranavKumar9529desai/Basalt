/**
 * Outgoing panel data — the cross-feature orchestration behind the Outgoing
 * links dock view (the mirror of `useBacklinkPanel`, opposite direction).
 *
 * Pull-on-visible-view (ADR-0139): rows are pulled from `app.metadata` only
 * while the hosting leaf is visible; vault invalidations while hidden mark
 * the panel stale and fetch nothing (`useVisiblePathQuery`, via the shared
 * link-panel core in `useLinkPanel`). The unlinked-mention scan additionally
 * waits for the user to expand that section, and re-runs after each
 * successful pull while expanded. Unlike the backlinks accordion, the
 * outgoing accordion is pane-level state: it survives note switches, and it
 * starts collapsed, matching the Obsidian pane.
 */
import { pathWithoutExt } from "@workspace/ui";
import { useState } from "react";
import type {
  OutgoingLinkEntry,
  OutgoingUnlinkedMatch,
} from "../../features/vault";
import { resolveActiveController } from "../actions/activeEditor";
import { openNote } from "../actions/workspaceActions";
import {
  useLinkPanelCore,
  useUnlinkedMentionScan,
  type PanelAppLike,
  type PanelLeafLike,
} from "./useLinkPanel";

const NO_LINKS: OutgoingLinkEntry[] = [];

export interface OutgoingPanel {
  links: OutgoingLinkEntry[];
  loading: boolean;
  loadError: boolean;
  unlinkedMentions: OutgoingUnlinkedMatch[];
  unlinkedExpanded: boolean;
  /** The note the panel currently shows — frozen path while pinned. */
  targetPath: string | null;
  toggleUnlinked: () => void;
  onLinkMatch: (match: OutgoingUnlinkedMatch, file: string) => Promise<boolean>;
}

export function useOutgoingPanel(
  leaf?: PanelLeafLike | null,
  app?: PanelAppLike | null,
): OutgoingPanel {
  const core = useLinkPanelCore<OutgoingLinkEntry>({
    leaf,
    app,
    emptyRows: NO_LINKS,
    query: (resolvedApp, path) =>
      resolvedApp.metadata.getOutgoingLinks<OutgoingLinkEntry[]>(path),
  });
  const targetPath = core.targetPath;

  const [unlinkedExpanded, setUnlinkedExpanded] = useState(false);
  const { mentions: unlinkedMentions, setMentions: setUnlinkedMentions } =
    useUnlinkedMentionScan<OutgoingUnlinkedMatch>({
      enabled: core.visible && unlinkedExpanded,
      targetPath,
      revision: core.revision,
      app: core.app,
      fetchMentions: (resolvedApp, path) =>
        resolvedApp.metadata.getOutgoingUnlinkedMentions<
          OutgoingUnlinkedMatch[]
        >(path),
      onError: (error) => {
        console.error(
          "[OutgoingLinksView] get_outgoing_unlinked_mentions failed:",
          error,
        );
      },
    });

  async function onLinkMatch(
    match: OutgoingUnlinkedMatch,
    file: string,
  ): Promise<boolean> {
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
      openNote(targetPath, match.line);
    }
    if (!(await linked)) return false;

    setUnlinkedMentions((entries) =>
      entries.filter(
        (entry) =>
          !(
            entry.line === match.line && entry.startColumn === match.startColumn
          ),
      ),
    );
    return true;
  }

  return {
    links: core.rows,
    loading: core.loading,
    loadError: core.loadError,
    unlinkedMentions,
    unlinkedExpanded,
    targetPath,
    toggleUnlinked: () => setUnlinkedExpanded((prev) => !prev),
    onLinkMatch,
  };
}
