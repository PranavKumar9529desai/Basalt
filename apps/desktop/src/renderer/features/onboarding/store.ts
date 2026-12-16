import { create } from "zustand";
import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import type { AppliedSettingsReport, ObsidianImportStatus } from "./types";

interface OnboardingState {
  status: ObsidianImportStatus | null;
  force: boolean;
  busy: boolean;
  error: string | null;
  dontAskAgain: boolean;
  setStatus: (status: ObsidianImportStatus | null, force?: boolean) => void;
  setBusy: (busy: boolean) => void;
  setError: (error: string | null) => void;
  setDontAskAgain: (checked: boolean) => void;
  reset: () => void;
}

let resetEpoch = 0;

export const useOnboardingStore = create<OnboardingState>((set) => ({
  status: null,
  force: false,
  busy: false,
  error: null,
  dontAskAgain: false,
  setStatus: (status, force = false) => set({ status, force, error: null }),
  setBusy: (busy) => set({ busy }),
  setError: (error) => set({ error }),
  setDontAskAgain: (dontAskAgain) => set({ dontAskAgain }),
  reset: () => {
    resetEpoch += 1;
    set({
      status: null,
      force: false,
      busy: false,
      error: null,
      dontAskAgain: false,
    });
  },
}));

export async function requestObsidianImport(
  force: boolean,
  expectedVaultPath?: string,
): Promise<ObsidianImportStatus | null> {
  const epoch = resetEpoch;
  try {
    const status = await getViewEndpoints().queries
      .plan_obsidian_import({
        force,
      })
      .then(expectSuccess);
    if (epoch !== resetEpoch) return null;
    if (
      expectedVaultPath &&
      status.state === "pending" &&
      status.vault_path !== expectedVaultPath
    ) {
      return null;
    }
    useOnboardingStore.getState().setStatus(status, force);
    return status;
  } catch (error) {
    if (epoch !== resetEpoch) return null;
    useOnboardingStore.getState().setError(String(error));
    return null;
  }
}

export async function applyObsidianImport(
  onApplied: (report: AppliedSettingsReport) => void,
): Promise<void> {
  const store = useOnboardingStore.getState();
  if (store.status?.state !== "pending" || store.busy) return;
  const epoch = resetEpoch;
  store.setBusy(true);
  store.setError(null);
  try {
    const report = await getViewEndpoints().queries
      .apply_obsidian_import({
        expected_generation: store.status.generation,
        force: store.force,
      })
      .then(expectSuccess);
    if (epoch !== resetEpoch) return;
    onApplied(report);
    store.setStatus(null);
    store.setDontAskAgain(false);
  } catch (error) {
    if (epoch !== resetEpoch) return;
    store.setError(String(error));
  } finally {
    if (epoch === resetEpoch) {
      store.setBusy(false);
    }
  }
}

export async function dismissObsidianImport(): Promise<void> {
  const store = useOnboardingStore.getState();
  if (store.status?.state !== "pending" || store.busy) return;
  const epoch = resetEpoch;
  if (store.dontAskAgain) {
    store.setBusy(true);
    try {
      await getViewEndpoints().queries
        .dismiss_obsidian_import({
          expected_generation: store.status.generation,
        })
        .then(expectSuccess);
    } catch (error) {
      if (epoch !== resetEpoch) return;
      store.setError(String(error));
      store.setBusy(false);
      return;
    }
    if (epoch !== resetEpoch) return;
    store.setBusy(false);
  }
  store.setStatus(null);
  store.setDontAskAgain(false);
}
