/**
 * Backlink panel data — the cross-feature orchestration behind the Backlinks
 * dock view.
 *
 * Lives in `shared/` (not `app-shell/`) because it couples three features:
 * the tabs layout (is this panel actually on screen?), the active note, and
 * the backlink queries. The shell view stays a thin renderer.
 *
 * Two independent gates keep queries off the note-open path:
 *  - **Visibility**: nothing is fetched unless the hosting dock is expanded
 *    and this tab is the active one in its group.
 *  - **Intent**: unlinked mentions additionally require the user to expand
 *    their accordion, and the flag resets on every note switch.
 */
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { useActiveNote } from "./useActiveNote";
import { useBacklinksStore } from "../stores/backlinksStore";
import { useDockTabContext, useTabsStore } from "../../features/tabs";
import type { BacklinkEntry, BacklinkMention } from "../../features/vault";
import { useVaultTreeStore } from "../../features/vault";
import { useBacklinkMentions } from "./useBacklinkMentions";
import { openNote } from "../actions/workspaceActions";

const NO_BACKLINKS: BacklinkEntry[] = [];

/** Freeze the panel on one note while its dock tab is pinned (ADR-043). */
function usePinnedBacklinks(
  pinned: boolean,
  live: BacklinkEntry[],
  livePath: string | null,
): { path: string | null; backlinks: BacklinkEntry[] } | null {
  const [frozen, setFrozen] = useState<{
    path: string | null;
    backlinks: BacklinkEntry[];
  } | null>(null);
  const prevPinned = useRef(false);

  useEffect(() => {
    if (pinned && !prevPinned.current) {
      setFrozen({ path: livePath, backlinks: live });
    } else if (!pinned) {
      setFrozen(null);
    }
    prevPinned.current = pinned;
  }, [pinned, live, livePath]);

  return pinned ? frozen : null;
}

export interface BacklinkPanel {
  backlinks: BacklinkEntry[];
  loading: boolean;
  loadError: boolean;
  unlinkedMentions: BacklinkEntry[];
  unlinkedExpanded: boolean;
  toggleUnlinked: () => void;
  onLinkMention: (path: string, mention: BacklinkMention) => Promise<boolean>;
}

export function useBacklinkPanel(): BacklinkPanel {
  const treeNodes = useVaultTreeStore((s) => s.treeNodes);
  const byPath = useBacklinksStore((s) => s.byPath);
  const pending = useBacklinksStore((s) => s.pending);
  const failed = useBacklinksStore((s) => s.failed);
  const ensure = useBacklinksStore((s) => s.ensure);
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
  const liveBacklinks = livePath
    ? (byPath[livePath] ?? NO_BACKLINKS)
    : NO_BACKLINKS;

  useEffect(() => {
    if (!isVisible || !livePath || livePath.startsWith("view://")) return;
    if (byPath[livePath]) return;
    void ensure(livePath);
  }, [byPath, ensure, isVisible, livePath]);

  const frozen = usePinnedBacklinks(pinned, liveBacklinks, livePath);
  const targetPath = frozen ? frozen.path : livePath;

  const [unlinkedExpanded, setUnlinkedExpanded] = useState(false);
  useEffect(() => {
    setUnlinkedExpanded(false);
  }, [targetPath]);

  const { unlinkedMentions, onLinkMention } = useBacklinkMentions({
    targetPath,
    treeNodes,
    openNote,
    enabled: isVisible && unlinkedExpanded,
  });

  return {
    backlinks: frozen?.backlinks ?? liveBacklinks,
    loading: livePath ? Boolean(pending[livePath]) : false,
    loadError: livePath ? Boolean(failed[livePath]) : false,
    unlinkedMentions,
    unlinkedExpanded,
    toggleUnlinked: () => setUnlinkedExpanded((prev) => !prev),
    onLinkMention,
  };
}
