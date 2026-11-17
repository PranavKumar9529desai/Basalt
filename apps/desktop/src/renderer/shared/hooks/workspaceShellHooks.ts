/**
 * Shell-owned wiring for the vault UI, lifted out of the deleted AppProvider.
 *
 * `useActiveNoteTab` used to be an inline selector inside the provider; it
 * stays a hook so any consumer selects the same single `TabModel` reference
 * and never the whole tabs/root records.
 *
 * `usePublishVaultUi` installs the vault controller, mutations, and selection
 * into the typed command port so registry-mounted dock views can read them
 * without a context object or a mirror store.
 */
import { useEffect, useLayoutEffect } from "react";
import { selectActiveTab, useTabsStore } from "../../features/tabs";
import type { TabModel } from "../../features/tabs";
import { useActiveNote } from "./useActiveNote";
import { useRecentsStore } from "../../features/tabs";
import {
  clearVaultWorkspace,
  installVaultWorkspace,
  useVaultTreeStore,
  type VaultWorkspacePort,
} from "../../features/vault";

/** The tab rendering the active note in the focused pane, if any. */
export function useActiveNoteTab(): TabModel | null {
  return useTabsStore(selectActiveTab);
}

/** Install the shell's vault controller/mutations/selection for dock views. */
export function usePublishVaultUi(ws: VaultWorkspacePort): void {
  // Layout effect, not an effect: registry views guard on `controller` being
  // present and render nothing until it is. Publishing after paint would leave
  // the file tree blank for one frame on every vault mount.
  useLayoutEffect(() => {
    installVaultWorkspace({
      controller: ws.controller,
      mutations: ws.mutations,
      selection: ws.selection,
    });
  }, [ws.controller, ws.mutations, ws.selection]);

  useEffect(() => () => clearVaultWorkspace(), []);
}

/** Recents LRU (T4): the active note is the single "recently opened" signal. */
export function useRecentsTracking(): void {
  const activeNotePath = useActiveNote()?.path ?? null;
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
