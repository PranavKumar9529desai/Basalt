/**
 * Shell-owned wiring for the vault UI, lifted out of the deleted AppProvider.
 *
 * `useActiveNoteTab` used to be an inline selector inside the provider; it
 * stays a hook so any consumer selects the same single `TabModel` reference
 * and never the whole tabs/root records.
 *
 * `usePublishVaultUi` writes the vault controller, mutations, and selection
 * into `useVaultUiStore` so registry-mounted dock views can read them without
 * a context object.
 */
import { useEffect, useLayoutEffect } from "react";
import {
  findLeaf,
  getTabByPath,
  useTabsStore,
} from "../../features/tabs";
import type { TabModel } from "../../features/tabs";
import { useActiveNoteStore } from "../../features/editor";
import { useRecentsStore } from "../../features/tabs";
import { useVaultTreeStore } from "../../features/vault";
import { useVaultUiStore } from "../../features/vault";

/** The tab rendering the active note in the focused pane, if any. */
export function useActiveNoteTab(): TabModel | null {
  const activeNotePath = useActiveNoteStore((s) => s.activeNote?.path ?? null);
  return useTabsStore((s) => {
    if (!activeNotePath) return null;
    const leaf = findLeaf(s.root, s.activePaneId);
    return leaf
      ? getTabByPath(leaf.tabGroup.tabIds, s.tabs, activeNotePath)
      : null;
  });
}

/** Publish the shell's vault controller/mutations/selection for dock views. */
export function usePublishVaultUi(
  vaultPath: string,
  ws: { controller: unknown; mutations: unknown; selection: unknown },
): void {
  const publish = useVaultUiStore((s) => s.publish);

  // Layout effect, not an effect: registry views guard on `controller` being
  // present and render nothing until it is. Publishing after paint would leave
  // the file tree blank for one frame on every vault mount.
  useLayoutEffect(() => {
    publish({
      vaultPath,
      controller: ws.controller as never,
      mutations: ws.mutations as never,
      selection: ws.selection as never,
    });
  }, [publish, vaultPath, ws.controller, ws.mutations, ws.selection]);

  useEffect(() => () => useVaultUiStore.getState().clear(), []);
}

/** Recents LRU (T4): the active note is the single "recently opened" signal. */
export function useRecentsTracking(): void {
  const activeNotePath = useActiveNoteStore((s) => s.activeNote?.path ?? null);
  const treeNodes = useVaultTreeStore((s) => s.treeNodes);
  const pushRecent = useRecentsStore((s) => s.pushRecent);
  const pruneRecents = useRecentsStore((s) => s.pruneRecents);

  useEffect(() => {
    if (activeNotePath) pushRecent(activeNotePath);
  }, [activeNotePath, pushRecent]);

  useEffect(() => {
    pruneRecents(treeNodes.filter((n) => n.kind === "file").map((n) => n.path));
  }, [treeNodes, pruneRecents]);
}
