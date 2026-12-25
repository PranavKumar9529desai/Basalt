import { useLayoutEffect, useRef } from "react";
import { useOnboardingStore } from "../store";
import type { AppliedSettingsReport } from "../types";
import {
  createObsidianImportTrigger,
  type ObsidianImportTriggerHandle,
} from "./useObsidianImport.native";

export interface UseObsidianImportOptions {
  vaultPath: string | undefined;
  ready: boolean;
  indexingSettled: boolean;
  onApplied: (report: AppliedSettingsReport) => void;
}

/**
 * Thin React adapter over `createObsidianImportTrigger`: subscribes to the
 * onboarding store for reactive snapshot fields and forwards prop changes to
 * the native trigger controller (wrapper cleanup deferred to #647).
 */
export function useObsidianImport(options: UseObsidianImportOptions) {
  const { vaultPath, ready, indexingSettled, onApplied } = options;
  const status = useOnboardingStore((state) => state.status);
  const busy = useOnboardingStore((state) => state.busy);
  const error = useOnboardingStore((state) => state.error);
  const dontAskAgain = useOnboardingStore((state) => state.dontAskAgain);

  const handleRef = useRef<ObsidianImportTriggerHandle | null>(null);
  const onAppliedRef = useRef(onApplied);
  onAppliedRef.current = onApplied;
  const optionsRef = useRef({ vaultPath, ready, indexingSettled });
  optionsRef.current = { vaultPath, ready, indexingSettled };

  useLayoutEffect(() => {
    const handle = createObsidianImportTrigger({
      ...optionsRef.current,
      onApplied: (report) => onAppliedRef.current(report),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      vaultPath,
      ready,
      indexingSettled,
      onApplied: (report) => onAppliedRef.current(report),
    });
  }, [vaultPath, ready, indexingSettled]);

  return {
    status,
    busy,
    error,
    dontAskAgain,
    apply: () => handleRef.current?.apply(),
    notNow: () => handleRef.current?.notNow(),
    setDontAskAgain: (checked: boolean) =>
      handleRef.current?.setDontAskAgain(checked),
  };
}
