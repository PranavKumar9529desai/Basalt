import { createEndpointTables, type EndpointTables } from "@workspace/platform";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { getOrCreateBootTransport } from "./bootTransport";
import { getActiveBasaltHost } from "./hostRef";

/**
 * Resolve the live endpoint tables for shared actions, commands, and
 * benchmarks: the active vault runtime first, then the active host, and only
 * as a pre-boot fallback the boot transport's tables.
 */
export function getLiveEndpoints(): EndpointTables {
  const runtime = getAppRuntime();
  if (runtime?.app.endpoints) return runtime.app.endpoints;
  const host = getActiveBasaltHost();
  if (host?.endpoints) return host.endpoints;
  return createEndpointTables(getOrCreateBootTransport());
}
