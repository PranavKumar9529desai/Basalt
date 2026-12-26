import type { OnboardingPresentation, OnboardingStore } from "../store";
import type { AppliedSettingsReport } from "../types";

export interface ObsidianImportTriggerOptions {
  vaultPath: string | undefined;
  ready: boolean;
  indexingSettled: boolean;
  onApplied: (report: AppliedSettingsReport) => void;
  onboarding?: OnboardingPresentation;
  store?: OnboardingStore;
}

export interface ObsidianImportTriggerHandle {
  update(next: Partial<ObsidianImportTriggerOptions>): void;
  apply(): void;
  notNow(): void;
  setDontAskAgain(checked: boolean): void;
  destroy(): void;
}

/**
 * Native onboarding import gate controller: triggers the vault import plan
 * once per vault after initial indexing settles, fences stale responses, and
 * exposes apply/dismiss actions over the onboarding store.
 */
export function createObsidianImportTrigger(
  initial: ObsidianImportTriggerOptions,
): ObsidianImportTriggerHandle {
  let current: ObsidianImportTriggerOptions = { ...initial };
  const onboarding = initial.onboarding;
  if (!onboarding) {
    throw new Error("ObsidianImportTrigger requires an onboarding presentation.");
  }
  const store = initial.store ?? onboarding.store;
  let attemptedVault: string | null = null;
  let requestId = 0;
  let destroyed = false;

  const resetForVault = (): void => {
    attemptedVault = null;
    requestId += 1;
    onboarding.store.getState().setStatus(null);
    onboarding.store.getState().setDontAskAgain(false);
  };

  const maybeRequest = (): void => {
    if (destroyed) return;
    const { vaultPath, ready, indexingSettled } = current;
    if (!vaultPath || !ready || attemptedVault === vaultPath) return;
    if (!indexingSettled) return;
    attemptedVault = vaultPath;
    const id = ++requestId;
    void onboarding.requestObsidianImport(false, vaultPath).then((result) => {
      if (requestId !== id) {
        onboarding.store.getState().setStatus(null);
      }
      return result;
    });
  };

  resetForVault();
  maybeRequest();

  return {
    update(next) {
      if (destroyed) return;
      const previous = current;
      current = { ...current, ...next };
      const vaultChanged =
        next.vaultPath !== undefined && next.vaultPath !== previous.vaultPath;
      if (vaultChanged) {
        resetForVault();
        maybeRequest();
        return;
      }
      if (
        next.ready !== undefined &&
        (next.ready !== previous.ready ||
          next.indexingSettled !== undefined &&
            next.indexingSettled !== previous.indexingSettled)
      ) {
        maybeRequest();
      } else if (
        next.indexingSettled !== undefined &&
        next.indexingSettled !== previous.indexingSettled
      ) {
        maybeRequest();
      }
    },
    apply() {
      if (destroyed) return;
      void onboarding.applyObsidianImport((report) => current.onApplied(report));
    },
    notNow() {
      if (destroyed) return;
      void onboarding.dismissObsidianImport();
    },
    setDontAskAgain(checked) {
      if (destroyed) return;
      store.getState().setDontAskAgain(checked);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      requestId += 1;
    },
  };
}
