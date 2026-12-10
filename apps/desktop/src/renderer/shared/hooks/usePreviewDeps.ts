import { expectSuccess, openUrl, queries } from "@workspace/platform";
import { useMemo } from "react";
import type { ViewServices } from "@workspace/views";
import { parseFrontmatter } from "../../features/editor";
import type { PreviewDeps } from "../../features/search";
import {
  findLinkTarget,
  openNote,
  revealFolder,
} from "../actions/workspaceActions";

export function usePreviewDeps(viewServices: ViewServices): PreviewDeps {
  return useMemo<PreviewDeps>(
    () => ({
      parseFrontmatter,
      runQuery: (dql: string) => queries.run_query({ dql }).then(expectSuccess),
      runTasksQuery: () => queries.get_tasks().then(expectSuccess),
      resolveAsset: viewServices.resolveAsset ?? (() => null),
      resolveLinkTargetKind: (target) =>
        findLinkTarget(target)?.type ?? "unresolved",
      getDrawingSvg: viewServices.getDrawingSvg,
      onOpenLink: (name: string) => {
        const target = findLinkTarget(name);
        if (!target) return;
        if (target.type === "folder") revealFolder(target.path);
        else void openNote(target.path);
      },
      openExternalLink: (url: string) => {
        void openUrl(url);
      },
      isMermaidTrusted: viewServices.isMermaidTrusted,
      trustMermaidVault: viewServices.trustMermaidVault,
    }),
    [
      viewServices.resolveAsset,
      viewServices.getDrawingSvg,
      viewServices.isMermaidTrusted,
      viewServices.trustMermaidVault,
    ],
  );
}
