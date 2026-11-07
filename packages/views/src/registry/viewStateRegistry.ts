import type { IDisposable } from "@workspace/ui";

/**
 * A ViewStateProvider supplies the live ephemeral presentation state
 * (scroll position, zoom, pan, column scroll, selection) of an active leaf.
 *
 * Implements the Passive Harvest pattern:
 * Active views do not need to spam store actions on every animation frame.
 * Instead, they register a provider here that is queried on demand during:
 * - Tab deactivation / switch
 * - Window close / quit flush
 * - Explicit workspace snapshot save
 */
export interface ViewStateProvider {
  getViewState(): unknown;
}

export class ViewStateRegistry {
  private _providers = new Map<string, ViewStateProvider>();

  get size(): number {
    return this._providers.size;
  }

  register(tabId: string, provider: ViewStateProvider): IDisposable {
    this._providers.set(tabId, provider);
    return {
      dispose: () => {
        if (this._providers.get(tabId) === provider) {
          this._providers.delete(tabId);
        }
      },
    };
  }

  unregister(tabId: string): void {
    this._providers.delete(tabId);
  }

  harvest(tabId: string): unknown | undefined {
    return this._providers.get(tabId)?.getViewState();
  }

  harvestAll(): Record<string, unknown> {
    const states: Record<string, unknown> = {};
    for (const [id, provider] of this._providers) {
      try {
        const state = provider.getViewState();
        if (state !== undefined && state !== null) {
          states[id] = state;
        }
      } catch (err) {
        console.error(`[viewStateRegistry] Failed to harvest view state for ${id}:`, err);
      }
    }
    return states;
  }

  clear(): void {
    this._providers.clear();
  }
}

export const viewStateRegistry = new ViewStateRegistry();
