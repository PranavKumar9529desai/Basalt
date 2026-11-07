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
import { invoke } from "@workspace/platform";
import { openUrl } from "@workspace/platform";
import { useMemo } from "react";
import type { QueryResult, TaskQuery } from "@workspace/editor";
import type { ViewServices } from "@workspace/views";
import { parseFrontmatter } from "../../features/editor";
import type { PreviewDeps } from "../../features/search";
import type { WorkspaceShellState } from "../types/workspaceShellState";
export function usePreviewDeps(
  ws: WorkspaceShellState,
  viewServices: ViewServices,
): PreviewDeps {
  const { findLinkTarget, openNote, revealFolder } = ws;
  return useMemo<PreviewDeps>(
    () => ({
      parseFrontmatter,
      runQuery: (dql: string) =>
        invoke<QueryResult>("run_query", {
          dql,
          path: "",
        }),
      runTasksQuery: (query: TaskQuery) =>
        invoke<QueryResult>("get_tasks", {
          query,
        }),
      resolveAsset: viewServices.resolveAsset ?? (() => null),
      resolveLinkTargetKind: (target) =>
        findLinkTarget(target)?.type ?? "unresolved",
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
