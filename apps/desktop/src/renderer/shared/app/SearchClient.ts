import type { DirectTransport } from "@workspace/platform";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot-safe runtime entry (ADR-0150)
import {
  createSearchController,
  type SearchController,
  type SearchStateUpdate,
  type SearchStore,
} from "../../features/search/runtime";
import type { EventBus } from "./EventBus";

/**
 * Vault-scoped search service owned by `App` (`createApp`).
 *
 * Binds the pure `SearchController` to the hub's explicit `DirectTransport`,
 * resets and invalidates in-flight overlay/dock/switcher/preview channels on
 * `vault:reset`, and disposes cleanly on vault switch or app teardown.
 *
 * No module-level mutable state lives here.
 */
export class SearchClient implements SearchController {
  private readonly controller: SearchController;
  private readonly unsubscribe: Array<() => void> = [];
  private disposed = false;

  constructor(
    directTransport: DirectTransport,
    events?: Pick<EventBus, "on">,
  ) {
    this.controller = createSearchController({
      getTransport: () => directTransport,
    });
    if (events) {
      this.unsubscribe.push(
        events.on("vault:reset", () => {
          this.reset();
        }),
      );
    }
  }

  getState(): SearchStore {
    return this.controller.getState();
  }

  setState(update: SearchStateUpdate): void {
    this.controller.setState(update);
  }

  subscribe(listener: () => void): () => void {
    return this.controller.subscribe(listener);
  }

  reset(): void {
    if (this.disposed) return;
    this.controller.reset();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.unsubscribe) off();
    this.unsubscribe.length = 0;
    this.controller.dispose();
  }
}
