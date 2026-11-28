import { create } from "zustand";
import { expectSuccess, queries } from "@workspace/platform";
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
}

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
}));

export async function requestObsidianImport(
  force: boolean,
  expectedVaultPath?: string,
): Promise<ObsidianImportStatus | null> {
  try {
    const status = await queries
      .plan_obsidian_import({
        force,
      })
      .then(expectSuccess);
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
    useOnboardingStore.getState().setError(String(error));
    return null;
  }
}

export async function applyObsidianImport(
  onApplied: (report: AppliedSettingsReport) => void,
): Promise<void> {
  const store = useOnboardingStore.getState();
  if (store.status?.state !== "pending" || store.busy) return;
  store.setBusy(true);
  store.setError(null);
  try {
    const report = await queries
      .apply_obsidian_import({
        expected_generation: store.status.generation,
        force: store.force,
      })
      .then(expectSuccess);
    onApplied(report);
    store.setStatus(null);
    store.setDontAskAgain(false);
  } catch (error) {
    store.setError(String(error));
  } finally {
    store.setBusy(false);
  }
}

export async function dismissObsidianImport(): Promise<void> {
  const store = useOnboardingStore.getState();
  if (store.status?.state !== "pending" || store.busy) return;
  if (store.dontAskAgain) {
    store.setBusy(true);
    try {
      await queries
        .dismiss_obsidian_import({
          expected_generation: store.status.generation,
        })
        .then(expectSuccess);
    } catch (error) {
      store.setError(String(error));
      store.setBusy(false);
      return;
    }
    store.setBusy(false);
  }
  store.setStatus(null);
  store.setDontAskAgain(false);
}
