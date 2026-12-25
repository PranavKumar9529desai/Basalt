/**
 * Pure async/menu action helpers for `FileExplorerController` (ADR-0149).
 */
import { createClipboard, expectSuccess, type EndpointTables } from "@workspace/platform";
import {
  basename,
  basenameWithoutMd,
  isMarkdownPath,
  pathWithoutExt,
} from "@workspace/utils/pure";
import {
  parseInlineName,
  resolveRenameName,
} from "../../features/vault/runtime";
import type { CreateNoteResult, FlatTreeNode } from "../../features/vault/types";
import type { ExplorerCopyAsFormat } from "./FileExplorerContextMenu";
import type { TreeGhostNode } from "./FileExplorerTree";

export function formatExplorerCopyText(
  format: ExplorerCopyAsFormat,
  node: { path: string; name: string },
  vaultPath: string | null,
): string {
  switch (format) {
    case "wikilink":
      return `[[${pathWithoutExt(node.path)}]]`;
    case "markdown":
      return `[${node.name}](${encodeURI(node.path)})`;
    case "path":
      return node.path;
    case "url": {
      const vault = vaultPath ? encodeURIComponent(basename(vaultPath)) : "";
      const file = encodeURIComponent(pathWithoutExt(node.path));
      return `obsidian://open?vault=${vault}&file=${file}`;
    }
  }
}

export function writeExplorerClipboard(
  text: string,
  writeClipboard: ((text: string) => Promise<void>) | undefined,
  getEndpoints: (() => EndpointTables | null) | undefined,
): Promise<void> {
  if (!text) return Promise.resolve();
  if (writeClipboard) return writeClipboard(text);
  const endpoints = getEndpoints?.();
  if (!endpoints) return Promise.resolve();
  return createClipboard(endpoints).writeText(text);
}

export async function runCreateUntitledNote(deps: {
  parent: string;
  getEndpoints?: () => EndpointTables | null;
  openFolder: (relPath: string) => void;
  onOpenCreatedNote?: (note: {
    name: string;
    path: string;
    renameOnOpen?: boolean;
    mode?: "current" | "tab" | "split";
    viewType?: string;
  }) => void | Promise<unknown>;
  onRefreshTree?: () => Promise<void>;
}): Promise<void> {
  const endpoints = deps.getEndpoints?.();
  if (!endpoints) return;
  if (deps.parent) deps.openFolder(deps.parent);
  const created: CreateNoteResult | null = await endpoints.queries
    .create_untitled_note({ parent: deps.parent || null })
    .then(expectSuccess);
  if (!created) return;
  void deps.onOpenCreatedNote?.({
    name: created.name,
    path: created.path,
    renameOnOpen: true,
    mode: "tab",
  });
  await deps.onRefreshTree?.();
}

export async function runCommitGhostEdit(deps: {
  node: TreeGhostNode;
  rawName: string;
  getEndpoints?: () => EndpointTables | null;
  openFolder: (relPath: string) => void;
  onOpenCreatedNote?: (note: {
    name: string;
    path: string;
  }) => void | Promise<unknown>;
  onRefreshTree?: () => Promise<void>;
}): Promise<void> {
  const parsed = parseInlineName(
    deps.rawName,
    deps.node.parentPath ?? deps.node.parentRelPath,
  );
  if (!parsed) return;
  const endpoints = deps.getEndpoints?.();
  if (!endpoints) return;
  if (parsed.isFolder || deps.node.isFolder) {
    const folderPath = await endpoints.queries
      .create_folder({
        name: parsed.leaf,
        parent: parsed.parentPath || null,
      })
      .then(expectSuccess);
    if (typeof folderPath === "string" && folderPath) {
      deps.openFolder(folderPath);
    }
    await deps.onRefreshTree?.();
    return;
  }
  const created = await endpoints.queries
    .create_note({
      name: parsed.leaf,
      parent: parsed.parentPath || null,
    })
    .then(expectSuccess);
  if (created) {
    void deps.onOpenCreatedNote?.({
      name: created.name,
      path: created.path,
    });
  }
  if (parsed.parentPath) deps.openFolder(parsed.parentPath);
  await deps.onRefreshTree?.();
}

export async function runCommitRename(deps: {
  node: TreeGhostNode;
  rawName: string;
  target: FlatTreeNode | undefined;
  getEndpoints?: () => EndpointTables | null;
  onRenameNode?: (
    target: { path: string; name: string; isFolder: boolean },
    newName: string,
  ) => Promise<unknown>;
  openFolder: (relPath: string) => void;
  onRefreshTree?: () => Promise<void>;
}): Promise<void> {
  const trimmed = deps.rawName.trim();
  const target = deps.target;
  if (!target || !trimmed || trimmed === target.name) return;
  const isFolder = deps.node.isFolder || target.kind === "folder";
  const resolved = resolveRenameName(trimmed, target.name, isFolder);
  if (resolved === basenameWithoutMd(target.name)) return;
  if (deps.onRenameNode) {
    await deps.onRenameNode(
      { path: target.path, name: target.name, isFolder },
      resolved,
    );
    return;
  }
  const endpoints = deps.getEndpoints?.();
  if (!endpoints) return;
  const isNote = !isFolder && isMarkdownPath(target.name);
  const result = isNote
    ? await endpoints.queries
        .rename_note({ path: target.path, new_name: resolved })
        .then(expectSuccess)
    : await endpoints.queries
        .rename_path({ path: target.path, new_name: resolved })
        .then(expectSuccess);
  if (isFolder && result?.path) deps.openFolder(result.path);
  await deps.onRefreshTree?.();
}

export async function runPastePaths(deps: {
  sourcePaths: string[];
  destPath: string;
  onPathsMoved?: (
    sourcePaths: string[],
    destinationRelPath: string,
  ) => Promise<boolean>;
  getEndpoints?: () => EndpointTables | null;
  onRefreshTree?: () => Promise<void>;
}): Promise<boolean> {
  if (deps.sourcePaths.length === 0) return false;
  if (deps.onPathsMoved) {
    return deps.onPathsMoved(deps.sourcePaths, deps.destPath);
  }
  const endpoints = deps.getEndpoints?.();
  if (!endpoints) return false;
  await endpoints.queries
    .move_paths({
      source_paths: deps.sourcePaths,
      destination_rel_path: deps.destPath || null,
    })
    .then(expectSuccess);
  await deps.onRefreshTree?.();
  return true;
}
