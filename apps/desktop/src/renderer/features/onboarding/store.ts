import { createSignalStore, type SignalStore } from "@workspace/utils/pure";
import {
  createOnboardingController,
  type OnboardingController,
  type OnboardingQueriesPort,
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

export type OnboardingStore = SignalStore<OnboardingState>;

export interface OnboardingPresentation {
  readonly store: OnboardingStore;
  readonly controller: OnboardingController;
  configureQueries(port: OnboardingQueriesPort | null): void;
  requestObsidianImport(
    force: boolean,
    expectedVaultPath?: string,
  ): Promise<ObsidianImportStatus | null>;
  applyObsidianImport(
    onApplied: (report: AppliedSettingsReport) => void,
  ): Promise<void>;
  dismissObsidianImport(): Promise<void>;
  dispose(): void;
}

/**
 * Vault-lifetime onboarding state + controller bound to an instance-local
 * query port; no module-level controller or query table.
 */
export function createOnboardingPresentation(): OnboardingPresentation {
  let queries: OnboardingQueriesPort | null = null;
  let controller!: OnboardingController;
  const store = createSignalStore<OnboardingState>(() => ({
    status: null,
    force: false,
    busy: false,
    error: null,
    dontAskAgain: false,
    setStatus: (status, force = false) =>
      controller.setStatus(status, force),
    setBusy: (busy) => controller.setBusy(busy),
    setError: (error) => controller.setError(error),
    setDontAskAgain: (dontAskAgain) => controller.setDontAskAgain(dontAskAgain),
    reset: () => controller.reset(),
  }));
  controller = createOnboardingController(
    {
      get: () => {
        const state = store.getState();
        return {
          status: state.status,
          force: state.force,
          busy: state.busy,
          error: state.error,
          dontAskAgain: state.dontAskAgain,
        };
      },
      update: (patch) => store.setState(patch),
    },
    () => {
      if (!queries) throw new Error("Onboarding queries are not configured.");
      return queries;
    },
  );
  return {
    store,
    controller,
    configureQueries(port): void {
      queries = port;
    },
    requestObsidianImport(force, expectedVaultPath) {
      return controller.requestObsidianImport(force, expectedVaultPath);
    },
    applyObsidianImport(onApplied) {
      return controller.applyObsidianImport(onApplied);
    },
    dismissObsidianImport() {
      return controller.dismissObsidianImport();
    },
    dispose(): void {
      controller.dispose();
    },
  };
}
