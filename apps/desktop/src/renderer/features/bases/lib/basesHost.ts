import type { ViewServices } from "@workspace/app-api";
import type { EndpointTables } from "@workspace/platform";

/**
 * Host-injected runtime capabilities for the bases feature. The app-shell
 * binds the active vault's endpoint table and view services when a runtime
 * activates and clears the binding on disposal.
 */
export interface BasesHostPort {
  readonly endpoints: () => EndpointTables;
  readonly services?: ViewServices;
}

let activeHost: BasesHostPort | null = null;

export function configureBasesHost(port: BasesHostPort | null): void {
  activeHost = port;
}

export function basesHost(): BasesHostPort | null {
  return activeHost;
}

export function requireBasesEndpoints(): EndpointTables {
  const endpoints = activeHost?.endpoints();
  if (!endpoints) throw new Error("Bases host endpoints are not configured.");
  return endpoints;
}

export function basesServices(): ViewServices | undefined {
  return activeHost?.services;
}
