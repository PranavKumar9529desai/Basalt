import { useLayoutEffect, useRef } from "react";

import {
  mountObsidianImportPrompt,
  type ObsidianImportPromptHandle,
} from "./ObsidianImportPrompt.native";
import type { AppliedSettingsReport } from "../types";

export interface ObsidianImportPromptProps {
  vaultPath: string | undefined;
  ready: boolean;
  indexingSettled: boolean;
  onApplied: (report: AppliedSettingsReport) => void;
}

/**
 * Thin React adapter over `mountObsidianImportPrompt` (wrapper cleanup
 * deferred to #647).
 */
export function ObsidianImportPrompt(props: ObsidianImportPromptProps) {
  const handleRef = useRef<ObsidianImportPromptHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const handle = mountObsidianImportPrompt({
      vaultPath: propsRef.current.vaultPath,
      ready: propsRef.current.ready,
      indexingSettled: propsRef.current.indexingSettled,
      onApplied: (report) => propsRef.current.onApplied(report),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      vaultPath: props.vaultPath,
      ready: props.ready,
      indexingSettled: props.indexingSettled,
      onApplied: (report) => propsRef.current.onApplied(report),
    });
  });

  return null;
}
