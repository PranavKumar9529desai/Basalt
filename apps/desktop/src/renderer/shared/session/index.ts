
export {
  useVaultSwitchStore,
  switchVaultOrchestrated,
  syncVaultSwitchStoreFromHost,
} from "./vaultSwitch";
export { useVaultSessionActions } from "./useVaultSessionActions";
export {
  getActiveBasaltHost,
  setActiveBasaltHost,
  clearActiveBasaltHost,
  type ActiveBasaltHost,
} from "./hostRef";
export {
  flushVaultWithBarrier,
  DEFAULT_VAULT_SWITCH_TIMEOUT_MS,
  type VaultFlushBarrierResult,
} from "./flushBarrier";

