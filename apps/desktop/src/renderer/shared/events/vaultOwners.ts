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
import type { VaultChangeBatchView } from "../app/types";

/**
 * One mirror-store owner of vault-change invalidation. The headless `App`
 * ingress (`shared/app/eventIngress`) owns transport listening, generation
 * gating and revision dedup; owners react to its `app.events` topics:
 *
 * - `vault:changed` → `apply(batch)`
 * - `vault:reset` → `reset()` (generation advanced / epoch restarted)
 * - `vault:revalidated` and `vault:indexing-complete` → `revalidate()`
 */
export interface VaultChangeOwner {
  readonly id: string;
  apply(batch: VaultChangeBatchView): void;
  reset(): void;
  revalidate(): void;
}

export interface VaultEventsLike {
  on(
    topic: "vault:changed",
    listener: (batch: VaultChangeBatchView) => void,
  ): () => void;
  on(topic: "vault:reset", listener: (payload: unknown) => void): () => void;
  on(
    topic: "vault:revalidated",
    listener: (payload: unknown) => void,
  ): () => void;
  on(
    topic: "vault:indexing-complete",
    listener: (payload: unknown) => void,
  ): () => void;
}

const OWNERS: VaultChangeOwner[] = [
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

function forEachOwner(
  verb: "apply" | "reset" | "revalidate",
  batch?: VaultChangeBatchView,
): void {
  for (const owner of OWNERS) {
    try {
      if (verb === "apply" && batch) owner.apply(batch);
      else if (verb === "reset") owner.reset();
      else owner.revalidate();
    } catch (err) {
      console.error(`[vaultOwners] ${owner.id}.${verb} failed:`, err);
    }
  }
}

export function registerVaultOwners(events: VaultEventsLike): () => void {
  const offs = [
    events.on("vault:changed", (batch) => forEachOwner("apply", batch)),
    events.on("vault:reset", () => forEachOwner("reset")),
    events.on("vault:revalidated", () => forEachOwner("revalidate")),
    events.on("vault:indexing-complete", () => forEachOwner("revalidate")),
  ];
  return () => {
    for (const off of offs) off();
  };
}
