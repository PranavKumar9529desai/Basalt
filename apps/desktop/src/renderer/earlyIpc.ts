import {
  createEndpointTables,
  expectSuccess,
  type DirectTransport,
} from "@workspace/platform";
import type { BootResult } from "./features/vault";
import { getOrCreateBootTransport } from "./shared/session/bootTransport";

// The one browser transport is created here, before any module graph
// that could race the core-port transfer, and threaded into the hub at
// runtime creation. Early boot/tree calls ride it through the generated
// endpoint tables while the hub does not exist yet.
const transport: DirectTransport = getOrCreateBootTransport();
const endpoints = createEndpointTables(transport);

const bootPromise = endpoints.queries
  .boot()
  .then(expectSuccess)
  .then((raw) => raw as unknown as BootResult)
  .catch(() => null);

const treePromise = bootPromise
  .then((boot) =>
    boot?.vault_path
      ? endpoints.bulk.get_vault_tree({}).then(expectSuccess)
      : null,
  )
  .catch(() => null);

(
  window as unknown as {
    __BASALT_EARLY_IPC__: {
      bootPromise: Promise<BootResult | null>;
      treePromise: Promise<ArrayBuffer | ArrayBufferView | null>;
      transport: DirectTransport;
    };
  }
).__BASALT_EARLY_IPC__ = { bootPromise, treePromise, transport };
