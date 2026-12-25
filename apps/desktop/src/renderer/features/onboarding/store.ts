import { createVanillaStore } from "@workspace/ui/components/vanillaStore";
import {
  createOnboardingController,
  type OnboardingSnapshot,
} from "./lib/onboardingController";
import type { AppliedSettingsReport, ObsidianImportStatus } from "./types";

export interface OnboardingState extends OnboardingSnapshot {
  setStatus: (status: ObsidianImportStatus | null, force?: boolean) => void;
  setBusy: (busy: boolean) => void;
  setError: (error: string | null) => void;
  setDontAskAgain: (checked: boolean) => void;
  reset: () => void;
}

/**
 * One controller bound to the zustand store port; the store actions and the
 * legacy function facade share its epoch fence.
 */
const controller = createOnboardingController({
  get: () => {
    const state = useOnboardingStore.getState();
    return {
      status: state.status,
      force: state.force,
      busy: state.busy,
      error: state.error,
      dontAskAgain: state.dontAskAgain,
    };
  },
  update: (patch) => useOnboardingStore.setState(patch),
});

/** Zustand adapter over the pure onboarding controller. */
export const useOnboardingStore = createVanillaStore<OnboardingState>(() => ({
  status: null,
  force: false,
  busy: false,
  error: null,
  dontAskAgain: false,
  setStatus: (status, force = false) => controller.setStatus(status, force),
  setBusy: (busy) => controller.setBusy(busy),
  setError: (error) => controller.setError(error),
  setDontAskAgain: (dontAskAgain) => controller.setDontAskAgain(dontAskAgain),
  reset: () => controller.reset(),
}));

export async function requestObsidianImport(
  force: boolean,
  expectedVaultPath?: string,
): Promise<ObsidianImportStatus | null> {
  return controller.requestObsidianImport(force, expectedVaultPath);
}

export async function applyObsidianImport(
  onApplied: (report: AppliedSettingsReport) => void,
): Promise<void> {
  return controller.applyObsidianImport(onApplied);
}

export async function dismissObsidianImport(): Promise<void> {
  return controller.dismissObsidianImport();
}
