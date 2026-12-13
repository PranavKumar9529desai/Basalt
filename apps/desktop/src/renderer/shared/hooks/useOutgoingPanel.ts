/**
 * Outgoing panel data — the cross-feature orchestration behind the Outgoing
 * links dock view (the mirror of `useBacklinkPanel`, opposite direction).
 *
 * Pull-on-visible-view (ADR-0139): rows are pulled from `app.metadata` only
 * while the hosting leaf is visible; vault invalidations while hidden mark
 * the panel stale and fetch nothing (`useVisiblePathQuery`). The
 * unlinked-mention scan additionally waits for the user to expand that
 * section, and re-runs after each successful pull while expanded. Unlike
 * the backlinks accordion, the outgoing accordion is pane-level state: it
 * survives note switches, and it starts collapsed, matching the Obsidian
 * pane.
 */
import { pathWithoutExt } from "@workspace/ui";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { useActiveNote } from "./useActiveNote";
import { useLeafVisible } from "./useLeafVisible";
import { useVisiblePathQuery } from "./useVisiblePathQuery";
import type { PanelAppLike, PanelLeafLike } from "./useBacklinkPanel";
import type {
  OutgoingLinkEntry,
  OutgoingUnlinkedMatch,
} from "../../features/vault";
import { resolveActiveController } from "../actions/activeEditor";
import { openNote } from "../actions/workspaceActions";

const NO_LINKS: OutgoingLinkEntry[] = [];

/**
 * Freeze the panel on one note while its dock tab is pinned (ADR-043). A
 * pin that lands while the live pull is still in flight captures once that
 * pull settles for the same note — freezing the loading placeholder would
 * pin an empty panel until unpin.
 */
function usePinnedLinks(
  pinned: boolean,
  live: OutgoingLinkEntry[],
  livePath: string | null,
  liveLoaded: boolean,
): { path: string | null; links: OutgoingLinkEntry[] } | null {
  const [frozen, setFrozen] = useState<{
    path: string | null;
    links: OutgoingLinkEntry[];
  } | null>(null);
  const prevPinned = useRef(false);
  const awaitingPull = useRef(false);

  useEffect(() => {
    if (pinned && !prevPinned.current) {
      // No loaded rows for the pin target yet: capture again once the
      // in-flight pull lands instead of freezing the empty placeholder.
      awaitingPull.current = !liveLoaded;
      setFrozen({ path: livePath, links: live });
    } else if (!pinned) {
      awaitingPull.current = false;
      setFrozen(null);
    } else if (
      awaitingPull.current &&
      liveLoaded &&
      livePath === frozen?.path
    ) {
      awaitingPull.current = false;
      setFrozen({ path: livePath, links: live });
    }
    prevPinned.current = pinned;
  }, [pinned, live, livePath, liveLoaded, frozen]);

  return pinned ? frozen : null;
}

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
  const pinned = leaf?.pinned ?? false;
  const isVisible = useLeafVisible(leaf ?? null);
  const activeNote = useActiveNote(isVisible);
  const resolvedApp = app ?? getAppRuntime()?.app ?? null;

  const livePath = useDeferredValue(activeNote?.path ?? null);
  const query = useVisiblePathQuery<OutgoingLinkEntry[]>({
    targetPath: livePath,
    visible: isVisible,
    events: resolvedApp?.events,
    query: resolvedApp
      ? (path) =>
          resolvedApp.metadata.getOutgoingLinks<OutgoingLinkEntry[]>(path)
      : null,
    relevant: (batch) => batch.truncated || batch.needsLinkRefresh,
  });
  const liveLinks = query.value ?? NO_LINKS;

  const frozen = usePinnedLinks(
    pinned,
    liveLinks,
    livePath,
    query.value !== null,
  );
  const targetPath = frozen ? frozen.path : livePath;

  const [unlinkedExpanded, setUnlinkedExpanded] = useState(false);
  const [unlinkedMentions, setUnlinkedMentions] = useState<
    OutgoingUnlinkedMatch[]
  >([]);

  useEffect(() => {
    setUnlinkedMentions([]);
  }, [targetPath]);

  useEffect(() => {
    if (
      !isVisible ||
      !unlinkedExpanded ||
      !targetPath ||
      targetPath.startsWith("view://") ||
      !resolvedApp
    ) {
      return;
    }
    let current = true;
    resolvedApp.metadata
      .getOutgoingUnlinkedMentions<OutgoingUnlinkedMatch[]>(targetPath)
      .then((matches) => {
        if (current) setUnlinkedMentions(matches);
      })
      .catch((error) => {
        console.error(
          "[OutgoingLinksView] get_outgoing_unlinked_mentions failed:",
          error,
        );
        if (current) setUnlinkedMentions([]);
      });
    return () => {
      current = false;
    };
    // `query.revision` re-runs the scan after a fresh pull (vault batches,
    // saves): the mention list would otherwise stay stale while the note is
    // being edited.
  }, [targetPath, isVisible, unlinkedExpanded, query.revision, resolvedApp]);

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
    links: frozen?.links ?? liveLinks,
    // Status follows the note the panel actually shows, so a pinned panel
    // keeps its frozen rows while the live note loads or fails.
    loading: query.loading,
    loadError: query.loadError,
    unlinkedMentions,
    unlinkedExpanded,
    targetPath,
    toggleUnlinked: () => setUnlinkedExpanded((prev) => !prev),
    onLinkMatch,
  };
}
