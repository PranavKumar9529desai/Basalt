import { bulk, expectSuccess, queries } from "@workspace/platform";
import type { BootResult } from "./features/vault";

const bootPromise = queries
  .boot()
  .then(expectSuccess)
  .then((raw) => raw as unknown as BootResult)
  .catch(() => null);

const treePromise = bootPromise
  .then((boot) =>
    boot?.vault_path ? bulk.get_vault_tree({}).then(expectSuccess) : null,
  )
  .catch(() => null);

(
  window as unknown as {
    __BASALT_EARLY_IPC__: {
      bootPromise: Promise<BootResult | null>;
      treePromise: Promise<ArrayBuffer | ArrayBufferView | null>;
    };
  }
).__BASALT_EARLY_IPC__ = { bootPromise, treePromise };
