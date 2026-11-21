import { useSyncExternalStore } from "react";

/**
 * A single cross-cutting vault revision. The host-event ingress bumps it once
 * per coalesced batch; every leaf that derives from the vault reads it.
 */
let revision = 0;
const listeners = new Set<() => void>();

export function getVaultRevision(): number {
  return revision;
}

export function bumpVaultRevision(): void {
  revision += 1;
  for (const listener of listeners) listener();
}

export function subscribeVaultRevision(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVaultRevision(): number {
  return useSyncExternalStore(subscribeVaultRevision, getVaultRevision, getVaultRevision);
}
