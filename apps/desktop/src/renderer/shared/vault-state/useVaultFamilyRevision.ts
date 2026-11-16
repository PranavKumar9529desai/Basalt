import { useSyncExternalStore } from "react";
import type { VaultDataFamily } from "../events/types";
import { vaultRevisionHub } from "./revisionHub";

const subscribe = (onChange: () => void) => {
  const subscription = vaultRevisionHub.onDidChange(() => onChange());
  return () => subscription.dispose();
};

/**
 * Current revision of one vault data family (ADR-107). Add it to a load's
 * dependency list to re-derive whenever the host reports that family stale.
 */
export function useVaultFamilyRevision(family: VaultDataFamily): number {
  return useSyncExternalStore(
    subscribe,
    () => vaultRevisionHub.revision(family),
    () => vaultRevisionHub.revision(family),
  );
}
