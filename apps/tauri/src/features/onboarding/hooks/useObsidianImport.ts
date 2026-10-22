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
  bootIndexing: boolean;
  indexing: boolean;
  indexingComplete: boolean;
  onApplied: (report: AppliedSettingsReport) => void;
}

export function useObsidianImport({
  vaultPath,
  ready,
  bootIndexing,
  indexing,
  indexingComplete,
  onApplied,
}: UseObsidianImportOptions) {
  const attemptedVault = useRef<string | null>(null);
  const status = useOnboardingStore((state) => state.status);
  const busy = useOnboardingStore((state) => state.busy);
  const error = useOnboardingStore((state) => state.error);
  const dontAskAgain = useOnboardingStore((state) => state.dontAskAgain);

  useEffect(() => {
    attemptedVault.current = null;
    useOnboardingStore.getState().setStatus(null);
    useOnboardingStore.getState().setDontAskAgain(false);
  }, [vaultPath]);

  useEffect(() => {
    if (!vaultPath || !ready || attemptedVault.current === vaultPath) return;
    if ((bootIndexing || indexing) && !indexingComplete) return;
    attemptedVault.current = vaultPath;
    void requestObsidianImport(false, vaultPath);
  }, [vaultPath, ready, bootIndexing, indexing, indexingComplete]);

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
