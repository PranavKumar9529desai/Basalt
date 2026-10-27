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
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useActiveNoteStore } from "../features/editor";
import { useDockTabContext, useTabsStore } from "../features/tabs";
import type { BacklinkEntry, BacklinkMention } from "../features/vault";
import { useVaultTreeStore } from "../features/vault";
import { useBacklinkMentions } from "./useBacklinkMentions";
import { useWorkspaceActions } from "./AppProvider";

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
  unlinkedMentions: BacklinkEntry[];
  unlinkedExpanded: boolean;
  toggleUnlinked: () => void;
  onLinkMention: (path: string, mention: BacklinkMention) => Promise<boolean>;
}

export function useBacklinkPanel(): BacklinkPanel {
  const activeNote = useActiveNoteStore((s) => s.activeNote);
  const activeNoteBacklinks = useActiveNoteStore((s) => s.activeNoteBacklinks);
  const treeNodes = useVaultTreeStore((s) => s.treeNodes);
  const { openNote } = useWorkspaceActions();
  const dockTab = useDockTabContext();
  const pinned = dockTab?.pinned ?? false;

  const [liveBacklinks, setLiveBacklinks] = useState<BacklinkEntry[]>([]);
  const currentBacklinks =
    activeNoteBacklinks.length > 0 ? activeNoteBacklinks : liveBacklinks;

  const frozen = usePinnedBacklinks(
    pinned,
    currentBacklinks,
    activeNote?.path ?? null,
  );
  const targetPath = frozen ? frozen.path : (activeNote?.path ?? null);

  const [unlinkedExpanded, setUnlinkedExpanded] = useState(false);
  useEffect(() => {
    setUnlinkedExpanded(false);
  }, [targetPath]);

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

  // Linked backlinks: fetched only while the panel is on screen. A closed dock
  // must cost zero IPC on note switches.
  useEffect(() => {
    if (!isVisible || !targetPath || targetPath.startsWith("view://")) {
      setLiveBacklinks([]);
      return;
    }
    let current = true;
    invoke<BacklinkEntry[]>("get_backlinks", { path: targetPath })
      .then((links) => {
        if (current) setLiveBacklinks(links);
      })
      .catch((err) => {
        console.error("[BacklinksView] get_backlinks failed:", err);
        if (current) setLiveBacklinks([]);
      });
    return () => {
      current = false;
    };
  }, [targetPath, isVisible]);

  const { unlinkedMentions, onLinkMention } = useBacklinkMentions({
    targetPath,
    treeNodes,
    openNote,
    enabled: isVisible && unlinkedExpanded,
  });

  return {
    backlinks: frozen?.backlinks ?? currentBacklinks,
    unlinkedMentions,
    unlinkedExpanded,
    toggleUnlinked: () => setUnlinkedExpanded((prev) => !prev),
    onLinkMention,
  };
}
