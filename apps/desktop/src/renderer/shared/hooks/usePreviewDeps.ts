import { expectSuccess, openUrl } from "@workspace/platform";
import { getBootEndpoints } from "../session/bootTransport";
import { useMemo } from "react";
import type { ViewServices } from "@workspace/views";
import { linkSurfaceConfig, parseFrontmatter } from "../../features/editor";
import type { PreviewDeps } from "../../features/search";
import {
  findLinkTarget,
  openNote,
  revealFolder,
} from "../actions/workspaceActions";

/**
 * Preview dependencies for the search preview and PDF export. The link/embed
 * capabilities are the same canonical fragment the editor surfaces use
 * (`linkSurfaceConfig`): note-embed claim, live-buffer reads and subpath
 * slicing live in one wiring only.
 */
export function usePreviewDeps(viewServices: ViewServices): PreviewDeps {
  const endpoints = viewServices.endpoints ?? getBootEndpoints();
  return useMemo<PreviewDeps>(() => {
    const linkSurface = linkSurfaceConfig(viewServices, () => null);
    return {
      ...linkSurface,
      parseFrontmatter,
      runQuery: (dql: string) =>
        endpoints.queries.run_query({ dql }).then(expectSuccess),
      runTasksQuery: () => endpoints.queries.get_tasks().then(expectSuccess),
      resolveAsset: (target, sourcePath) =>
        viewServices.resolveAsset?.(target, sourcePath) ?? null,
      resolveLinkTargetKind: (target, sourcePath) =>
        findLinkTarget(target, sourcePath)?.type ?? "unresolved",
      getDrawingSvg: viewServices.getDrawingSvg
        ? (path, sourcePath) =>
            viewServices.getDrawingSvg!(path, sourcePath)
        : undefined,
      onOpenLink: (name: string) => {
        const target = findLinkTarget(name);
        if (!target) return;
        if (target.type === "folder") revealFolder(target.path);
        else void openNote(target.path);
      },
      openExternalLink: (url: string) => {
        void openUrl(endpoints, url);
      },
      onOpenTag: (tag: string) => viewServices.openSearch?.(`tag:${tag}`),
      isMermaidTrusted: viewServices.isMermaidTrusted,
      trustMermaidVault: viewServices.trustMermaidVault,
    };
  }, [endpoints, viewServices]);
}
