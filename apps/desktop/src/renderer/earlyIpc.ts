import {
  createEndpointTables,
  expectSuccess,
  type DirectTransport,
} from "@workspace/platform";
import type { BootResult } from "./features/vault";
import {
  EARLY_IPC_HANDOFF_KEY,
  getOrCreateBootTransport,
  type EarlyIpcHandoff,
} from "./shared/session/bootTransport";

// The one browser transport is created here before the main entry evaluates,
// and handed to BasaltHost through a single one-shot window property that the
// host consumes and deletes before first paint (ADR-0149, ADR-0153).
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

const handoff: EarlyIpcHandoff<BootResult> = {
  bootPromise,
  treePromise,
  transport,
};

(window as unknown as Record<string, unknown>)[EARLY_IPC_HANDOFF_KEY] = handoff;
