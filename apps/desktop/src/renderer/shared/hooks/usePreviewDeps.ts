import { expectSuccess, openUrl } from "@workspace/platform";
import { getBootEndpoints } from "../session/bootTransport";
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
  const endpoints = viewServices.endpoints ?? getBootEndpoints();
  return useMemo<PreviewDeps>(
    () => ({
      parseFrontmatter,
      runQuery: (dql: string) => endpoints.queries.run_query({ dql }).then(expectSuccess),
      runTasksQuery: () => endpoints.queries.get_tasks().then(expectSuccess),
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
        void openUrl(endpoints, url);
      },
      isMermaidTrusted: viewServices.isMermaidTrusted,
      trustMermaidVault: viewServices.trustMermaidVault,
    }),
    [
      endpoints,
      viewServices.resolveAsset,
      viewServices.getDrawingSvg,
      viewServices.isMermaidTrusted,
      viewServices.trustMermaidVault,
    ],
  );
}
