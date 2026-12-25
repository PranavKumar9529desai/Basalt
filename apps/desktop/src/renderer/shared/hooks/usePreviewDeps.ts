import { expectSuccess, openUrl } from "@workspace/platform";
import type { ViewServices } from "@workspace/app-api";
import {
  HoverPopoverManager,
  linkSurfaceConfig,
  parseFrontmatter,
} from "../../features/editor";
import type { PreviewDeps } from "../../features/search";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { findLinkTarget, openNote, revealFolder } from "../actions/workspaceActions";

export interface PreviewDepsBundle {
  deps: PreviewDeps;
  /** Drop the hover popover's listeners when the hosting component unmounts. */
  dispose: () => void;
}

/**
 * Preview dependencies for the search preview and PDF export. Link and embed
 * capabilities are the same canonical fragment the editor surfaces use
 * (`linkSurfaceConfig`): note-embed claim, live-buffer reads and subpath
 * slicing live in one wiring only.
 */
export function createPreviewDeps(viewServices: ViewServices): PreviewDepsBundle {
  const endpoints = viewServices.endpoints ?? getAppRuntime()?.app.endpoints;
  if (!endpoints) {
    throw new Error("Preview dependencies require active hub endpoints.");
  }
  const linkSurface = linkSurfaceConfig(viewServices, () => null);
  const resolveTarget = (name: string, sourcePath?: string) =>
    linkSurface.findLinkTarget?.(name, sourcePath) ??
    findLinkTarget(name, sourcePath);
  const openPath = (
    path: string,
    options?: Parameters<ViewServices["openNote"]>[1],
  ): void => {
    if (viewServices.openNote) void viewServices.openNote(path, options);
    else void openNote(path, options);
  };
  const readNoteText = async (path: string): Promise<string | null> => {
    try {
      return (
        (await viewServices.readPreviewText?.(path)) ??
        (await endpoints.queries.open_note({ path }).then(expectSuccess))
      );
    } catch {
      return null;
    }
  };
  const hoverManager = new HoverPopoverManager({
    ...linkSurface,
    readFile: async (path) => {
      const text = await readNoteText(path);
      if (text === null) throw new Error(`Note unreadable: ${path}`);
      return text;
    },
    onOpenLink: (name, options) => {
      const target = resolveTarget(name);
      if (!target) return;
      if (target.type === "folder") revealFolder(target.path);
      else openPath(target.path, options);
    },
  });
  const deps: PreviewDeps = {
    ...linkSurface,
    parseFrontmatter,
    runQuery: (dql: string) =>
      endpoints.queries.run_query({ dql }).then(expectSuccess),
    runTasksQuery: () => endpoints.queries.get_tasks().then(expectSuccess),
    resolveAsset: (target, sourcePath) =>
      viewServices.resolveAsset?.(target, sourcePath) ?? null,
    readNoteText,
    onOpenLink: (name: string, sourcePath?: string) => {
      const target = resolveTarget(name, sourcePath);
      if (!target) return;
      if (target.type === "folder") revealFolder(target.path);
      else openPath(target.path);
    },
    openExternalLink: (url: string) => {
      void openUrl(endpoints, url);
    },
    onOpenTag: (tag: string) => viewServices.openSearch?.(`tag:${tag}`),
    isMermaidTrusted: viewServices.isMermaidTrusted,
    trustMermaidVault: viewServices.trustMermaidVault,
    onHoverLink: (hover) => hoverManager.show(hover),
    onHoverLeave: (anchorEl) => hoverManager.onLeave(anchorEl),
    onDismissHover: () => hoverManager.dismiss(),
  };
  return { deps, dispose: () => hoverManager.dismiss() };
}
