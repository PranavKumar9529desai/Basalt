import { bumpVaultRevision } from "@workspace/views";
import {
  refreshVaultTree,
  useIndexingStore,
  useVaultTreeStore,
} from "../../features/vault";
import { useVaultTagsStore } from "../../features/tags";
import { useBacklinksStore } from "../../features/backlinks";
import { useOutgoingLinksStore } from "../../features/outgoing-links";
import { refreshAssets, useAssetsStore } from "../../features/assets";
import type {
  VaultChangeIngress,
  VaultChangeOwner,
} from "./vaultChangeIngress";

export function registerVaultOwners(ingress: VaultChangeIngress): () => void {
  const owners: VaultChangeOwner[] = [
    {
      id: "vault-tree",
      apply: (batch) => useVaultTreeStore.getState().applyVaultChanges(batch),
      reset: () => useVaultTreeStore.getState().reset(),
      revalidate: () => {
        void refreshVaultTree();
      },
    },
    {
      id: "vault-tags",
      apply: (batch) => useVaultTagsStore.getState().apply(batch),
      reset: () => {
        useVaultTagsStore.getState().reset();
        void useVaultTagsStore.getState().loadRecords();
      },
      revalidate: () => {
        void useVaultTagsStore.getState().load();
      },
    },
    {
      id: "backlinks",
      apply: (batch) => useBacklinksStore.getState().apply(batch),
      reset: () => useBacklinksStore.getState().reset(),
      revalidate: () => useBacklinksStore.getState().invalidateAll(),
    },
    {
      id: "outgoing-links",
      apply: (batch) => useOutgoingLinksStore.getState().apply(batch),
      reset: () => useOutgoingLinksStore.getState().reset(),
      revalidate: () => useOutgoingLinksStore.getState().invalidateAll(),
    },
    {
      id: "assets",
      apply: (batch) => useAssetsStore.getState().applyVaultChanges(batch),
      reset: () => useAssetsStore.getState().reset(),
      revalidate: () => {
        void refreshAssets();
      },
    },
    {
      id: "indexing",
      apply: () => {},
      reset: () => useIndexingStore.getState().reset(),
      revalidate: () => {},
    },
    {
      id: "graph",
      apply: () => bumpVaultRevision(),
      reset: () => bumpVaultRevision(),
      revalidate: () => bumpVaultRevision(),
    },
  ];

  const unregister = owners.map((owner) => ingress.registerOwner(owner));
  return () => {
    for (const off of unregister) off();
  };
}
