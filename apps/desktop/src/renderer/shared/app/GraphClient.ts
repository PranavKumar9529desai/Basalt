import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { GraphSessionService } from "../../features/graph/runtime";
import type { EventBus } from "./EventBus";

/**
 * Vault-scoped graph session client bound to the active vault's generated
 * endpoint table. Owned by `App` (`createApp`); `vault:reset` and app
 * disposal release every native session so IDs stay scoped to the active vault.
 */
export class GraphClient extends GraphSessionService {
  private unsubscribe: (() => void) | null = null;

  constructor(
    endpoints: EndpointTables,
    events?: Pick<EventBus, "on">,
  ) {
    super({
      open: (args) =>
        endpoints.bulk
          .graph_session_open(
            args as Parameters<EndpointTables["bulk"]["graph_session_open"]>[0],
          )
          .then(expectSuccess),
      step: (args) =>
        endpoints.bulk
          .graph_session_step(
            args as Parameters<EndpointTables["bulk"]["graph_session_step"]>[0],
          )
          .then(expectSuccess),
      close: (sessionId) =>
        endpoints.queries.graph_session_close({ sessionId }).then(expectSuccess),
    });
    if (events) {
      this.unsubscribe = events.on("vault:reset", () => {
        this.reset();
      });
    }
  }

  override dispose(): void {
    if (this.isDisposed) return;
    this.unsubscribe?.();
    this.unsubscribe = null;
    super.dispose();
  }
}

export function createGraphClient(
  endpoints: EndpointTables,
  events?: Pick<EventBus, "on">,
): GraphClient {
  return new GraphClient(endpoints, events);
}
