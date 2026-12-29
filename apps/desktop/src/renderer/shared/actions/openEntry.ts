import { getLiveEndpoints } from "../session/liveEndpoints";
/**
 * Routing helpers for "open this vault path" (document-entry-routing plan,
 * Step 6). The dispatch itself lives in `shared/workspaceActions.openNote`: facts → route →
 * registered view in a tab, or the OS default handler. Nothing defaults to markdown.
 */
import { expectSuccess } from "@workspace/platform";
import { isNotePath } from "@workspace/utils/pure";
import { isFolderUri } from "@workspace/utils/pure";
import type { EntryFacts, Route } from "@workspace/app-api";
import { getAppRuntime } from "./appRuntimeRef";
import { findVaultTreeNode as findVaultNode } from "../../features/vault/runtime";
import type { FlatTreeNode } from "../../features/vault";
import { getHostPresentation } from "../app/hostPresentation";

function lookupTreeNode(
  path: string,
  treeNodes?: readonly FlatTreeNode[] | ReadonlyMap<string, FlatTreeNode>,
): FlatTreeNode | undefined {
  if (treeNodes && "get" in treeNodes && typeof treeNodes.get === "function") {
    return treeNodes.get(path);
  }
  return findVaultNode(
    path,
    undefined,
    Array.isArray(treeNodes) ? treeNodes : undefined,
  );
}

/** Indexed kind is trusted only when the path can actually be a document. */
export async function entryFactsFor(
  path: string,
  treeNodes?: readonly FlatTreeNode[] | ReadonlyMap<string, FlatTreeNode>,
): Promise<EntryFacts> {
  const node = lookupTreeNode(path, treeNodes);
  if (node?.leafKind && isNotePath(path)) {
    return { document: node.leafKind, content: "text" };
  }
  const endpoints = getAppRuntime()?.app.endpoints ?? getLiveEndpoints();
  return endpoints.queries.classify_entry({ path }).then(expectSuccess);
}

/** Synchronous route when the path or indexed tree node settles it without
 *  a backend classification call; null defers to the async routeEntry. */
export function routeEntrySync(
  path: string,
  treeNodes?: readonly FlatTreeNode[] | ReadonlyMap<string, FlatTreeNode>,
): Route | null {
  if (path.startsWith("view://")) {
    return { kind: "view", type: path.slice("view://".length) };
  }
  const node = lookupTreeNode(path, treeNodes);
  if (isFolderUri(path) || node?.kind === "folder") {
    return { kind: "view", type: "folder" };
  }
  if (!node?.leafKind || !isNotePath(path)) return null;
  const views = getAppRuntime()?.app.views;
  if (!views) return null;
  return views.resolve(
    path,
    { document: node.leafKind, content: "text" },
    getHostPresentation().settingsData.get("fileAssociations"),
  );
}

/** Facts → registry route. `view://<type>` and `folder://<path>` route directly. */
export async function routeEntry(
  path: string,
  treeNodes?: readonly FlatTreeNode[] | ReadonlyMap<string, FlatTreeNode>,
): Promise<Route> {
  if (path.startsWith("view://")) {
    return { kind: "view", type: path.slice("view://".length) };
  }
  if (isFolderUri(path) || lookupTreeNode(path, treeNodes)?.kind === "folder") {
    return { kind: "view", type: "folder" };
  }
  const facts = await entryFactsFor(path, treeNodes);
  const views = getAppRuntime()?.app.views;
  return views
    ? views.resolve(path, facts, getHostPresentation().settingsData.get("fileAssociations"))
    : { kind: "system" };
}
/** Hands a non-document file to the OS default handler (backend refuses executables). */
export async function openInSystem(path: string): Promise<void> {
  const endpoints = getAppRuntime()?.app.endpoints ?? getLiveEndpoints();
  expectSuccess(await endpoints.hostCommands.open_in_system({ path }));
}
