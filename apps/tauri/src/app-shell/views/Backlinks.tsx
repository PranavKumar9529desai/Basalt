import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { BacklinksView as BacklinksList } from "../../features/vault";
import type { BacklinkEntry } from "../../features/vault";
import { useDockTabContext, useTabsStore } from "../../features/tabs";
import { useAppContext, useBacklinkMentions } from "../../shared";

/**
 * Backlinks view — the right dock's registered view.
 *
 * Honors the dock pin (ADR-043): while its dock tab is pinned, the panel
 * freezes on the note that was active when the pin was set (or when a
 * restored pinned session mounts) and stops following the active note.
 * Unpinning resumes live tracking.
 */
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

export function BacklinksView() {
  const { activeNoteBacklinks, activeNote, openNote, treeNodes } =
    useAppContext();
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
  const isDockOpen = useTabsStore((s) => Boolean(s.docks[side] && !s.docks[side]!.collapsed));
  const isTabActive = useTabsStore((s) => {
    const dock = s.docks[side];
    if (!dock || !dockTab?.groupId) return true;
    const group = dock.groups.find((g) => g.id === dockTab.groupId);
    return group ? group.activeTabId === dockTab.tabId : true;
  });
  const isVisible = isDockOpen && isTabActive;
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

  const backlinks = frozen?.backlinks ?? currentBacklinks;

  const { unlinkedMentions, onLinkMention } = useBacklinkMentions({
    targetPath,
    treeNodes,
    openNote,
    enabled: isVisible && unlinkedExpanded,
  });

  return (
    <BacklinksList
      backlinks={backlinks}
      unlinkedMentions={unlinkedMentions}
      unlinkedExpanded={unlinkedExpanded}
      onToggleUnlinked={() => setUnlinkedExpanded((prev) => !prev)}
      onOpenNote={(path, line) => openNote(path, line)}
      onLinkMention={onLinkMention}
    />
  );
}
