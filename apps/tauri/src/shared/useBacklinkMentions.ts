import { invoke } from "@tauri-apps/api/core";
import { pathWithoutExt } from "@workspace/ui";
import { useEffect, useState } from "react";
import {
  findVaultNode,
  type BacklinkEntry,
  type BacklinkMention,
  type FlatTreeNode,
} from "../features/vault";
import { resolveActiveController } from "./activeEditor";

interface UseBacklinkMentionsOptions {
  targetPath: string | null;
  treeNodes: FlatTreeNode[];
  openNote: (path: string, line?: number) => void;
  enabled?: boolean;
}

export function useBacklinkMentions({
  targetPath,
  treeNodes,
  openNote,
  enabled = true,
}: UseBacklinkMentionsOptions) {
  const [unlinkedMentions, setUnlinkedMentions] = useState<BacklinkEntry[]>([]);

  useEffect(() => {
    setUnlinkedMentions([]);
  }, [targetPath]);

  useEffect(() => {
    if (!enabled || !targetPath || targetPath.startsWith("view://")) {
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
  }, [targetPath, enabled]);

  async function onLinkMention(
    path: string,
    mention: BacklinkMention,
  ): Promise<boolean> {
    if (!targetPath || !mention.matchText) return false;
    const controller = resolveActiveController();
    if (!controller) return false;
    const target = findVaultNode(targetPath) ?? treeNodes.find(
      (node) => node.kind === "file" && node.path === targetPath,
    );
    if (!target) return false;

    const linked = controller.linkMention(
      path,
      mention.line,
      mention.matchText,
      pathWithoutExt(target.path),
      mention.startColumn,
      mention.endColumn,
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

  return { unlinkedMentions, onLinkMention };
}
