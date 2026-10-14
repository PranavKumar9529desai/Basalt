import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { BacklinksView as BacklinksList } from "../../features/vault";
import type { BacklinkEntry, BacklinkMention } from "../../features/vault";
import { useDockTabContext } from "../../features/tabs";
import { resolveActiveController, useAppContext } from "../../shared";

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
  const [unlinkedMentions, setUnlinkedMentions] = useState<BacklinkEntry[]>([]);

  useEffect(() => {
    if (!targetPath) {
      setUnlinkedMentions([]);
      return;
    }
    let current = true;
    invoke<BacklinkEntry[]>("get_unlinked_mentions", { path: targetPath })
      .then((mentions) => {
        if (current) setUnlinkedMentions(mentions);
      })
      .catch((error) => {
        console.error("[BacklinksView] get_unlinked_mentions failed:", error);
        if (current) setUnlinkedMentions([]);
      });
    return () => {
      current = false;
    };
  }, [targetPath]);

  async function linkMention(
    path: string,
    mention: BacklinkMention,
  ): Promise<boolean> {
    if (!targetPath || !mention.matchText) return false;
    const controller = resolveActiveController();
    if (!controller) return false;
    const target = treeNodes.find(
      (node) => node.kind === "file" && node.path === targetPath,
    );
    if (!target) return false;

    const linked = controller.linkMention(
      path,
      mention.line,
      mention.matchText,
      target.relPath.replace(/\.md$/i, ""),
    );
    if (controller.activeTab()?.path !== path) openNote(path, mention.line);
    if (!(await linked)) return false;

    setUnlinkedMentions((entries) =>
      entries
        .map((entry) =>
          entry.path === path
            ? {
                ...entry,
                mentions: entry.mentions.filter(
                  (candidate) => candidate.line !== mention.line,
                ),
              }
            : entry,
        )
        .filter((entry) => entry.mentions.length > 0),
    );
    return true;
  }

  return (
    <BacklinksList
      backlinks={backlinks}
      unlinkedMentions={unlinkedMentions}
      onOpenNote={(path, line) => openNote(path, line)}
      onLinkMention={linkMention}
    />
  );
}
