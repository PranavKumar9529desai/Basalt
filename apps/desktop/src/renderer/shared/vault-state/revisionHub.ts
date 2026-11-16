import { invoke } from "@workspace/platform";
import { RevisionStore } from "@workspace/utils";
import type {
  DataChangedEvent,
  VaultDataFamily,
} from "../events/types";

const FAMILIES: readonly VaultDataFamily[] = ["tree", "tags", "links", "assets"];

/**
 * The renderer's single record of which vault-derived family changed.
 *
 * Fed only by `vault://data-changed` through `AppEventBridge`; views read a
 * family revision and re-derive when it moves (ADR-107). Revisions reset with
 * the vault generation, so a late event from a previous vault cannot advance
 * the current one.
 */
class VaultRevisionHub {
  private readonly store = new RevisionStore<VaultDataFamily>(FAMILIES);
  private generation: number | null = null;
  private lastRevision: number | null = null;

  get onDidChange() {
    return this.store.onDidChange;
  }

  revision(family: VaultDataFamily): number {
    return this.store.revision(family);
  }

  /** Apply one drained host batch. Stale generations are dropped. */
  apply(event: DataChangedEvent): void {
    if (this.generation !== null && event.generation !== this.generation) {
      this.generation = event.generation;
      this.lastRevision = event.revision;
      this.store.reset();
      return;
    }
    this.generation = event.generation;
    this.lastRevision = Math.max(this.lastRevision ?? 0, event.revision);
    this.store.bump(...event.families);
  }

  /**
   * Reconcile against the host revision (ADR-107, dropped-event recovery). Events are
   * droppable, so a focus/visibility pull asks the host where it is: a higher
   * revision than the last applied batch means at least one event was lost,
   * and every family is re-derived because the missing set is unknown.
   */
  sync(host: VaultRevisionSnapshot): void {
    if (this.generation !== null && host.generation !== this.generation) {
      this.generation = host.generation;
      this.lastRevision = host.revision;
      this.store.reset();
      return;
    }
    if (this.lastRevision === null) {
      this.generation = host.generation;
      this.lastRevision = host.revision;
      return;
    }
    if (host.revision > this.lastRevision) {
      this.lastRevision = host.revision;
      this.store.bumpAll();
    }
  }

  /** New vault generation (boot stage) — every family starts over. */
  reset(): void {
    this.generation = null;
    this.lastRevision = null;
    this.store.reset();
  }
}

export interface VaultRevisionSnapshot {
  generation: number;
  revision: number;
}

/** Pull the host revision and reconcile a possibly dropped event. */
export async function syncVaultRevision(): Promise<void> {
  try {
    const host = await invoke<VaultRevisionSnapshot>("get_vault_revision");
    vaultRevisionHub.sync(host);
  } catch (err) {
    console.error("[vault-state] get_vault_revision failed:", err);
  }
}

export const vaultRevisionHub = new VaultRevisionHub();
