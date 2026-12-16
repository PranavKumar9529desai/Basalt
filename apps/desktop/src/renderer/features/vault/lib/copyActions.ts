import { basename, pathWithoutExt } from "@workspace/ui";
import { createClipboard } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import type { CopyAsFormat } from "@workspace/ui/components/file-tree";

export type { CopyAsFormat };

/** A tree node as Copy As sees it — canonical path + display name. */
export interface CopyNode {
  /** Vault-relative path including extension, e.g. `notes/My note.md`. */
  path: string;
  /** Display name (stem), e.g. `My note`. */
  name: string;
}

/**
 * Build the clipboard text for a Copy As format. Vault-name-dependent formats
 * (URL) need the vault root to derive the vault name.
 */
export function buildCopyAsText(
  format: CopyAsFormat,
  node: CopyNode,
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

/** Copy a node to the OS clipboard in the requested format. */
export async function copyNodeAs(
  format: CopyAsFormat,
  node: CopyNode,
  vaultPath: string | null,
): Promise<void> {
  const text = buildCopyAsText(format, node, vaultPath);
  if (!text) return;
  await createClipboard(getViewEndpoints()).writeText(text);
}

/** Copy several nodes (e.g. a tree selection) to the OS clipboard. Text is
 *  newline-joined so a file-manager-style Ctrl+C multiline paste is usable
 *  and each line is still a complete path. */
export async function copyPathsAs(
  format: CopyAsFormat,
  nodes: CopyNode[],
  vaultPath: string | null,
): Promise<void> {
  const text = nodes
    .map((node) => buildCopyAsText(format, node, vaultPath))
    .filter(Boolean)
    .join("\n");
  if (text) await createClipboard(getViewEndpoints()).writeText(text);
}
