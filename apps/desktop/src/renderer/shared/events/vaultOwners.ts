import { bumpVaultRevision } from "@workspace/views";
import {
  refreshVaultTree,
  useIndexingStore,
  useVaultTreeStore,
} from "../../features/vault";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining tags store only; the barrel re-exports TagDialogs which pulls ui-popup into the boot graph
import { useVaultTagsStore } from "../../features/tags/vaultTagsStore";
import { useBacklinksStore } from "../stores/backlinksStore";
import { useOutgoingLinksStore } from "../stores/outgoingLinksStore";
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
