import { useCallback, useEffect, useRef } from "react";
import {
  applyObsidianImport,
  dismissObsidianImport,
  requestObsidianImport,
  useOnboardingStore,
} from "../store";
import type { AppliedSettingsReport } from "../types";

export interface UseObsidianImportOptions {
  vaultPath: string | undefined;
  ready: boolean;
  indexingSettled: boolean;
  onApplied: (report: AppliedSettingsReport) => void;
}
export function useObsidianImport({
  vaultPath,
  ready,
  indexingSettled,
  onApplied,
}: UseObsidianImportOptions) {
  const attemptedVault = useRef<string | null>(null);
  const requestId = useRef(0);
  const status = useOnboardingStore((state) => state.status);
  const busy = useOnboardingStore((state) => state.busy);
  const error = useOnboardingStore((state) => state.error);
  const dontAskAgain = useOnboardingStore((state) => state.dontAskAgain);

  useEffect(() => {
    attemptedVault.current = null;
    requestId.current += 1;
    useOnboardingStore.getState().setStatus(null);
    useOnboardingStore.getState().setDontAskAgain(false);
  }, [vaultPath]);

  useEffect(() => {
    if (!vaultPath || !ready || attemptedVault.current === vaultPath) return;
    if (!indexingSettled) return;
    attemptedVault.current = vaultPath;
    const current = ++requestId.current;
    void requestObsidianImport(false, vaultPath).then((result) => {
      if (requestId.current !== current) {
        useOnboardingStore.getState().setStatus(null);
      }
      return result;
    });
  }, [vaultPath, ready, indexingSettled]);

  const apply = useCallback(() => {
    void applyObsidianImport(onApplied);
  }, [onApplied]);

  const notNow = useCallback(() => {
    void dismissObsidianImport();
  }, []);

  const setDontAskAgain = useCallback((checked: boolean) => {
    useOnboardingStore.getState().setDontAskAgain(checked);
  }, []);

  return { status, busy, error, dontAskAgain, apply, notNow, setDontAskAgain };
}
