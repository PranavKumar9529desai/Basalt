import { useEffect, useRef, useState } from "react";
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
  const frozen = usePinnedBacklinks(
    pinned,
    activeNoteBacklinks,
    activeNote?.path ?? null,
  );
  const backlinks = frozen?.backlinks ?? activeNoteBacklinks;
  const targetPath = frozen ? frozen.path : (activeNote?.path ?? null);
  const [unlinkedExpanded, setUnlinkedExpanded] = useState(false);
  const isRightDockOpen = useTabsStore((s) => !s.docks.right?.collapsed);
  const { unlinkedMentions, onLinkMention } = useBacklinkMentions({
    targetPath,
    treeNodes,
    openNote,
    enabled: isRightDockOpen && unlinkedExpanded,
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
