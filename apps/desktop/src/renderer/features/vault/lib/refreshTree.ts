/**
 * The one vault-owned implementation of "re-fetch the vault tree".
 *
 * Coalescing lives on the per-vault controller instance, so a watcher burst
 * produces one scan while vault switches dispose the old in-flight state.
 */
import type { EndpointTables } from "@workspace/platform";
import type { TreeDecodeResult, FileSortOrder } from "../types";

export interface RefreshVaultTreeOptions {
  sortOrder?: FileSortOrder;
  sortOnly?: boolean;
}

export interface VaultTreeRefreshTarget {
  applyTreeBytes(data: unknown): TreeDecodeResult;
  reset(): void;
}

export class VaultTreeRefreshController {
  private inFlight: Promise<void> | null = null;
  private pending: RefreshVaultTreeOptions | null = null;
  private endpointsProvider: (() => EndpointTables) | null = null;

  constructor(private readonly target: VaultTreeRefreshTarget) {}

  /** Bind the host-owned endpoint table used by tree refreshes. */
  configureEndpoints(
    getEndpoints: (() => EndpointTables) | null,
  ): void {
    this.endpointsProvider = getEndpoints;
  }

  dispose(): void {
    this.endpointsProvider = null;
    this.pending = null;
    this.inFlight = null;
  }

  trigger(options: RefreshVaultTreeOptions = {}): void {
    void this.refresh(options);
  }

  refresh(options: RefreshVaultTreeOptions = {}): Promise<void> {
    if (this.inFlight) {
      // Coalesce concurrent requests, preserving non-sortOnly if either request is structural.
      this.pending = {
        sortOrder: options.sortOrder ?? this.pending?.sortOrder,
        sortOnly: Boolean(
          options.sortOnly && (this.pending ? this.pending.sortOnly : true),
        ),
      };
      return this.inFlight;
    }

    let currentOptions: RefreshVaultTreeOptions | null = options;
    const run = async () => {
      while (currentOptions) {
        const next = currentOptions;
        currentOptions = null;
        this.pending = null;
        try {
          await this.readOnce(next);
        } catch (err) {
          console.error("[vaultTree] get_vault_tree failed:", err);
        }
        if (this.pending) {
          currentOptions = this.pending;
          this.pending = null;
        }
      }
    };

    const request = run();
    this.inFlight = request;
    return request.finally(() => {
      if (this.inFlight === request) this.inFlight = null;
    });
  }

  private async readOnce(options: RefreshVaultTreeOptions): Promise<void> {
    const args = options.sortOrder ? { sortOrder: options.sortOrder } : {};
    for (let attempt = 0; attempt < 2; attempt++) {
      const endpoints = this.endpointsProvider?.();
      if (!endpoints) {
        throw new Error("Vault tree endpoints are not configured.");
      }
      const outcome = await endpoints.bulk.get_vault_tree(args);
      if (outcome.ok) {
        const decoded = this.target.applyTreeBytes(outcome.value);
        if (!decoded.ok) {
          console.error(
            "[vaultTree] get_vault_tree decode failed:",
            decoded.error,
          );
        }
        return;
      }
      if (outcome.error.code === "stale_generation") continue;
      if (outcome.error.code === "core_restarted") {
        this.target.reset();
        continue;
      }
      console.error("[vaultTree] get_vault_tree failed:", outcome.error);
      return;
    }
  }
}
