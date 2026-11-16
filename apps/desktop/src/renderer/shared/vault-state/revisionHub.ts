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
      this.store.reset();
      return;
    }
    this.generation = event.generation;
    this.store.bump(...event.families);
  }

  /** New vault generation (boot stage) — every family starts over. */
  reset(): void {
    this.generation = null;
    this.store.reset();
  }
}

export const vaultRevisionHub = new VaultRevisionHub();
