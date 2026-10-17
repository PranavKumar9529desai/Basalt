/**
 * usePreviewDeps — the reading-mode dependency bag for the search preview
 * (features/search PreviewDeps, ADR-022 full reading-mode parity).
 *
 * Composed in shared/ because it wires four owners no single feature may
 * import: editor (parseFrontmatter), search (run_query / get_tasks IPC),
 * vault+workspace (findLinkTarget/openNote/revealFolder, resolveAsset), and the OS opener.
 * Previously composed inline in app-shell/Shell.tsx — orchestration, so it
 * belongs here.
 *
 * The identity contract inherited from the shell: `parseFrontmatter` is a
 * stable module fn and the rest are stable callbacks, so the bag identity is
 * stable across renders.
 */
import { openUrl } from "@tauri-apps/plugin-opener";
import { useMemo } from "react";
import type { ViewServices } from "@workspace/views";
import { parseFrontmatter } from "../features/editor";
import type { PreviewDeps } from "../features/search";
import type { AppContextValue } from "./AppProvider";
export function usePreviewDeps(
  ws: AppContextValue,
  viewServices: ViewServices,
): PreviewDeps {
  const { findLinkTarget, openNote, revealFolder } = ws;
  return useMemo<PreviewDeps>(
    () => ({
      parseFrontmatter,
      // Skip live database query execution in read-only preview panes (packages/editor/src/editor-groups.ts:142).
      // Renders ```dql and ```tasks blocks as fast, clean syntax-highlighted code fences without IPC blocking.
      runQuery: undefined,
      runTasksQuery: undefined,
      resolveAsset: viewServices.resolveAsset ?? (() => null),
      getDrawingSvg: viewServices.getDrawingSvg,
      onOpenLink: (name: string) => {
        const target = findLinkTarget(name);
        if (!target) return;
        if (target.type === "folder") revealFolder(target.path);
        else openNote(target.path);
      },
      openExternalLink: (url: string) => {
        void openUrl(url);
      },
    }),
    [
      viewServices.resolveAsset,
      viewServices.getDrawingSvg,
      findLinkTarget,
      revealFolder,
      openNote,
    ],
  );
}
