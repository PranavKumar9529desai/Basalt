import {
  createBrowserTransport,
  createEndpointTables,
  type BootResult as WireBootResult,
  type DirectTransport,
  type EndpointTables,
} from "@workspace/platform";
import { getAppRuntime } from "../actions/appRuntimeRef";

/**
 * Window key for the single one-shot handoff written by `earlyIpc.ts` and
 * consumed + deleted by `BasaltHost` before first paint (ADR-0149/0153).
 */
export const EARLY_IPC_HANDOFF_KEY = "__BASALT_EARLY_IPC__";

/**
 * One-shot handoff object from `earlyIpc.ts` to `BasaltHost`.
 *
 * `earlyIpc.ts` starts the single browser transport and fires the initial
 * `boot` and `get_vault_tree` calls before the main entry evaluates.
 * `BasaltHost` consumes this object once via {@link consumeEarlyIpcHandoff}
 * and deletes the property from `window` so it is consumed once.
 */
export interface EarlyIpcHandoff<TBoot = WireBootResult> {
  readonly bootPromise: Promise<TBoot | null>;
  readonly treePromise: Promise<ArrayBuffer | ArrayBufferView | null>;
  readonly transport: DirectTransport;
}

/**
 * Read and immediately delete the one-shot `earlyIpc` handoff object.
 * Returns `null` when absent (tests, fallback boot, or already consumed).
 */
export function consumeEarlyIpcHandoff<
  TBoot = WireBootResult,
>(): EarlyIpcHandoff<TBoot> | null {
  const host = bootWindow();
  if (!host || !(EARLY_IPC_HANDOFF_KEY in host)) return null;
  const handoff = host[EARLY_IPC_HANDOFF_KEY] as
    | EarlyIpcHandoff<TBoot>
    | undefined;
  delete host[EARLY_IPC_HANDOFF_KEY];
  return handoff ?? null;
}

/**
 * The one browser transport for this window, created explicitly at boot
 * (early IPC runs before the host exists) and adopted by `BasaltHost`.
 * The instance is stashed on `window` because the early-IPC entry module
 * and the main entry module evaluate as separate bundles; the stash keeps
 * both on the same instance. Tests that inject a fake transport bypass
 * this helper entirely.
 */
const BOOT_TRANSPORT_KEY = "__BASALT_BOOT_TRANSPORT__";

type BootWindow = Record<string, unknown>;

function bootWindow(): BootWindow | null {
  return typeof window !== "undefined"
    ? (window as unknown as BootWindow)
    : null;
}

let activeHostTransport: DirectTransport | null = null;
let activeHostEndpoints: EndpointTables | null = null;

/** Bind the active `BasaltHost` transport/endpoints as the shared source. */
export function setActiveHostTransport(
  transport: DirectTransport,
  endpoints: EndpointTables,
): void {
  activeHostTransport = transport;
  activeHostEndpoints = endpoints;
  const host = bootWindow();
  if (host) host[BOOT_TRANSPORT_KEY] = transport;
}

/** Clear the active `BasaltHost` binding if it matches `transport`. */
export function clearActiveHostTransport(transport?: DirectTransport): void {
  if (transport === undefined || activeHostTransport === transport) {
    activeHostTransport = null;
    activeHostEndpoints = null;
  }
}

/** The active host transport, stashed boot transport, or a fresh one. */
export function getOrCreateBootTransport(): DirectTransport {
  if (activeHostTransport) return activeHostTransport;
  const host = bootWindow();
  const existing = host?.[BOOT_TRANSPORT_KEY] as DirectTransport | undefined;
  if (existing) return existing;
  const transport = createBrowserTransport();
  if (host) host[BOOT_TRANSPORT_KEY] = transport;
  return transport;
}

const tablesByTransport = new WeakMap<DirectTransport, EndpointTables>();

/**
 * The live host/hub endpoint tables when registered, else the boot
 * transport's tables — all over the same transport instance.
 */
export function getSharedEndpoints(): EndpointTables {
  return (
    activeHostEndpoints ??
    getAppRuntime()?.app.endpoints ??
    getBootEndpoints()
  );
}

/** Endpoint tables bound to the boot transport (one set per transport). */
export function getBootEndpoints(): EndpointTables {
  if (activeHostEndpoints) return activeHostEndpoints;
  const transport = getOrCreateBootTransport();
  let endpoints = tablesByTransport.get(transport);
  if (!endpoints) {
    endpoints = createEndpointTables(transport);
    tablesByTransport.set(transport, endpoints);
  }
  return endpoints;
}
