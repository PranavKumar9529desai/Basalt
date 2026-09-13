import { useEffect, useRef, useState } from "react";
import { BacklinksSidebar } from "../../features/vault/components/BacklinksSidebar";
import type { BacklinkEntry } from "../../features/vault/types";
import { useDockTabContext } from "../../features/tabs";
import { useAppContext } from "../../shared";

/**
 * Backlinks view — the right dock's registered view.
 *
 * Honors the dock pin (ADR-051): while its dock tab is pinned, the panel
 * freezes on the note that was active when the pin was set (or when a
 * restored pinned session mounts) and stops following the active note.
 * Unpinning resumes live tracking.
 */
function usePinnedBacklinks(
  pinned: boolean,
  live: BacklinkEntry[],
  livePath: string | null,
): BacklinkEntry[] | null {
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

  return pinned && frozen ? frozen.backlinks : null;
}

export function Backlinks() {
  const { activeNoteBacklinks, activeNote, openNote } = useAppContext();
  const dockTab = useDockTabContext();
  const pinned = dockTab?.pinned ?? false;
  const frozen = usePinnedBacklinks(
    pinned,
    activeNoteBacklinks,
    activeNote?.path ?? null,
  );

  return (
    <BacklinksSidebar
      backlinks={frozen ?? activeNoteBacklinks}
      onOpenNote={(path, line) => openNote(path, line)}
    />
  );
}
