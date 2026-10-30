/**
 * Routing helpers for "open this vault path" (document-entry-routing plan,
 * Step 6). The dispatch itself lives in `shared/workspaceActions.openNote`: facts → route →
 * registered view in a tab, or the OS default handler. Nothing defaults to markdown.
 */
import { invoke } from "@tauri-apps/api/core";
import { isNotePath } from "@workspace/ui";
import {
  viewRegistry,
  type EntryFacts,
  type Route,
} from "@workspace/views";
import { findVaultNode, type FlatTreeNode } from "../features/vault";
import { getSetting } from "../features/settings";

/** Indexed kind is trusted only when the path can actually be a document. */
export async function entryFactsFor(
  path: string,
  treeNodes?: readonly FlatTreeNode[] | ReadonlyMap<string, FlatTreeNode>,
): Promise<EntryFacts> {
  let node: FlatTreeNode | undefined;
  if (treeNodes && "get" in treeNodes && typeof treeNodes.get === "function") {
    node = treeNodes.get(path);
  } else {
    node = findVaultNode(path);
    if (!node && Array.isArray(treeNodes)) {
      node = treeNodes.find((n) => n.kind === "file" && n.path === path);
    }
  }
  if (node?.leafKind && isNotePath(path)) {
    return { document: node.leafKind, content: "text" };
  }
  return invoke<EntryFacts>("classify_entry", { path });
}

/** Facts → registry route. `view://<type>` addresses a view directly. */
export async function routeEntry(
  path: string,
  treeNodes?: readonly FlatTreeNode[] | ReadonlyMap<string, FlatTreeNode>,
): Promise<Route> {
  if (path.startsWith("view://")) {
    return { kind: "view", type: path.slice("view://".length) };
  }
  const facts = await entryFactsFor(path, treeNodes);
  return viewRegistry.resolve(path, facts, getSetting("fileAssociations"));
}
/** Hands a non-document file to the OS default handler (backend refuses executables). */
export function openInSystem(path: string): Promise<void> {
  return invoke<void>("open_in_system", { path });
}
