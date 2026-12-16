import type {
  DirectTransport,
  EndpointTables,
} from "@workspace/platform";
import type { ViewServices } from "../types/index";

let current: ViewServices | null = null;
const listeners = new Set<() => void>();

/** The installed services, or `null` before the shell has installed them. */
export function getViewServices(): ViewServices | null {
  return current;
}

/**
 * Endpoint tables bound to the hub transport, installed with the view
 * services. Feature lib code with no React layer resolves tables here;
 * the shell installs services before any view renders.
 */
export function getViewEndpoints(): EndpointTables {
  const endpoints = current?.endpoints;
  if (!endpoints) {
    throw new Error(
      "[viewServices] endpoint tables unavailable: no installed view services",
    );
  }
  return endpoints;
}

/** Hub transport installed with the view services. */
export function getViewTransport(): DirectTransport {
  const transport = current?.directTransport;
  if (!transport) {
    throw new Error(
      "[viewServices] direct transport unavailable: no installed view services",
    );
  }
  return transport;
}

/**
 * Install the workbench services. The shell calls this synchronously while
 * rendering, before any dock or pane body mounts. Re-installing the same
 * object is a no-op.
 */
export function installViewServices(services: ViewServices | null): void {
  if (current === services) return;
  current = services;
  for (const listener of listeners) listener();
}

export function subscribeViewServices(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
