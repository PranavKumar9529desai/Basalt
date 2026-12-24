/**
 * Boot-safe runtime entry (ADR-0150): pure descriptor and activation only.
 * UI views remain behind the lazy `index.ts` entry.
 */
export interface VaultRuntimeActivation {
  readonly id: "vault";
  dispose(): void;
}

export interface VaultRuntimeDescriptor {
  readonly id: "vault";
  activate(): VaultRuntimeActivation;
}

export function activateVaultRuntime(): VaultRuntimeActivation {
  return {
    id: "vault",
    dispose() {},
  };
}

export const vaultRuntimeDescriptor: VaultRuntimeDescriptor = {
  id: "vault",
  activate: activateVaultRuntime,
};
