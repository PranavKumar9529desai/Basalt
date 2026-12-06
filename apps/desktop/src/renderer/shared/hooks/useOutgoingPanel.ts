/**
 * Outgoing panel data — the cross-feature orchestration behind the Outgoing
 * links dock view (the mirror of `useBacklinkPanel`, opposite direction).
 *
 * Two gates keep work off the note-open path: nothing is fetched unless the
 * hosting dock is expanded and this tab is active in its group, and the
 * unlinked-mention scan (a full name pass over the vault) additionally waits
 * for the user to expand that section. Unlike the backlinks accordion, the
 * outgoing accordion is pane-level state: it survives note switches, and it
 * starts collapsed, matching the Obsidian pane.
 */
import { expectSuccess, queries } from "@workspace/platform";
import { pathWithoutExt } from "@workspace/ui";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { useActiveNote } from "./useActiveNote";
import { useOutgoingLinksStore } from "../stores/outgoingLinksStore";
import { useDockTabContext, useTabsStore } from "../../features/tabs";
import type {
  OutgoingLinkEntry,
  OutgoingUnlinkedMatch,
} from "../../features/vault";
import { resolveActiveController } from "../actions/activeEditor";
import { openNote } from "../actions/workspaceActions";

const NO_LINKS: OutgoingLinkEntry[] = [];

/** Freeze the panel on one note while its dock tab is pinned (ADR-043). */
function usePinnedLinks(
  pinned: boolean,
  live: OutgoingLinkEntry[],
  livePath: string | null,
): { path: string | null; links: OutgoingLinkEntry[] } | null {
  const [frozen, setFrozen] = useState<{
    path: string | null;
    links: OutgoingLinkEntry[];
  } | null>(null);
  const prevPinned = useRef(false);

  useEffect(() => {
    if (pinned && !prevPinned.current) {
      setFrozen({ path: livePath, links: live });
    } else if (!pinned) {
      setFrozen(null);
    }
    prevPinned.current = pinned;
  }, [pinned, live, livePath]);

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

export function useOutgoingPanel(): OutgoingPanel {
  const byPath = useOutgoingLinksStore((s) => s.byPath);
  const pending = useOutgoingLinksStore((s) => s.pending);
  const failed = useOutgoingLinksStore((s) => s.failed);
  const ensure = useOutgoingLinksStore((s) => s.ensure);
  const revision = useOutgoingLinksStore((s) => s.revision);
  const dockTab = useDockTabContext();
  const pinned = dockTab?.pinned ?? false;

  const side = dockTab?.side ?? "right";
  const isDockOpen = useTabsStore((s) =>
    Boolean(s.docks[side] && !s.docks[side]!.collapsed),
  );
  const isTabActive = useTabsStore((s) => {
    const dock = s.docks[side];
    if (!dock || !dockTab?.groupId) return true;
    const group = dock.groups.find((g) => g.id === dockTab.groupId);
    return group ? group.activeTabId === dockTab.tabId : true;
  });
  const isVisible = isDockOpen && isTabActive;
  const activeNote = useActiveNote(isVisible);

  const livePath = useDeferredValue(activeNote?.path ?? null);
  const liveLinks = livePath ? (byPath[livePath] ?? NO_LINKS) : NO_LINKS;

  useEffect(() => {
    if (!isVisible || !livePath || livePath.startsWith("view://")) return;
    if (byPath[livePath]) return;
    void ensure(livePath);
  }, [byPath, ensure, isVisible, livePath]);

  const frozen = usePinnedLinks(pinned, liveLinks, livePath);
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
      targetPath.startsWith("view://")
    ) {
      return;
    }
    let current = true;
    queries
      .get_outgoing_unlinked_mentions({
        path: targetPath,
      })
      .then(expectSuccess)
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
    // `revision` re-runs the scan after vault batches (saves): the mention
    // list would otherwise stay stale while the note is being edited.
  }, [targetPath, isVisible, unlinkedExpanded, revision]);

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
    loading: targetPath ? Boolean(pending[targetPath]) : false,
    loadError: targetPath ? Boolean(failed[targetPath]) : false,
    unlinkedMentions,
    unlinkedExpanded,
    targetPath,
    toggleUnlinked: () => setUnlinkedExpanded((prev) => !prev),
    onLinkMatch,
  };
}
