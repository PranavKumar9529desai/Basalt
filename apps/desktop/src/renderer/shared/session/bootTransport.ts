import {
  createBrowserTransport,
  createEndpointTables,
  type DirectTransport,
  type EndpointTables,
} from "@workspace/platform";
import { getAppRuntime } from "../actions/appRuntimeRef";

/**
 * The one browser transport for this window, created explicitly at boot
 * (early IPC runs before the hub exists) and threaded into `createApp`
 * by the wiring layer. The instance is stashed on `window` because the
 * early-IPC entry module and the main entry module evaluate as separate
 * bundles; the stash keeps both on the same instance. Tests that inject
 * a fake transport bypass this helper entirely.
 */
const BOOT_TRANSPORT_KEY = "__BASALT_BOOT_TRANSPORT__";

type BootWindow = Record<string, unknown>;

function bootWindow(): BootWindow | null {
  return typeof window !== "undefined"
    ? (window as unknown as BootWindow)
    : null;
}

/** The stashed boot transport, or a fresh browser transport stashed now. */
export function getOrCreateBootTransport(): DirectTransport {
  const host = bootWindow();
  const existing = host?.[BOOT_TRANSPORT_KEY] as DirectTransport | undefined;
  if (existing) return existing;
  const transport = createBrowserTransport();
  if (host) host[BOOT_TRANSPORT_KEY] = transport;
  return transport;
}

const tablesByTransport = new WeakMap<DirectTransport, EndpointTables>();

/**
 * The live hub's endpoint tables when a runtime is registered, else the
 * boot transport's tables — the same transport instance in production,
 * so either source drives the one hub seam.
 */
export function getSharedEndpoints(): EndpointTables {
  return getAppRuntime()?.app.endpoints ?? getBootEndpoints();
}

/** Endpoint tables bound to the boot transport (one set per transport). */
export function getBootEndpoints(): EndpointTables {
  const transport = getOrCreateBootTransport();
  let endpoints = tablesByTransport.get(transport);
  if (!endpoints) {
    endpoints = createEndpointTables(transport);
    tablesByTransport.set(transport, endpoints);
  }
  return endpoints;
}
