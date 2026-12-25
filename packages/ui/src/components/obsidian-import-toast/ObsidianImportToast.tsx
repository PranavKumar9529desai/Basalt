import { useLayoutEffect, useRef } from "react";
import {
  mountObsidianImportToast,
  type ObsidianImportToastHandle,
} from "./ObsidianImportToast.native";

export interface ObsidianImportToastProps {
  appSettings: number;
  vaultSettings: number;
  conflicts: number;
  readyKeys: string[];
  conflictKeys: string[];
  dontAskAgain: boolean;
  busy?: boolean;
  error?: string | null;
  onDontAskAgainChange: (checked: boolean) => void;
  onApply: () => void;
  onNotNow: () => void;
  className?: string;
}

/**
 * Thin React adapter over `mountObsidianImportToast` for remaining legacy
 * callers (wrapper cleanup deferred to #647).
 */
export function ObsidianImportToast(props: ObsidianImportToastProps) {
  const hostRef = useRef<HTMLOutputElement | null>(null);
  const handleRef = useRef<ObsidianImportToastHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountObsidianImportToast(host, {
      appSettings: propsRef.current.appSettings,
      vaultSettings: propsRef.current.vaultSettings,
      conflicts: propsRef.current.conflicts,
      readyKeys: propsRef.current.readyKeys,
      conflictKeys: propsRef.current.conflictKeys,
      dontAskAgain: propsRef.current.dontAskAgain,
      busy: propsRef.current.busy,
      error: propsRef.current.error,
      className: propsRef.current.className,
      onDontAskAgainChange: (checked) =>
        propsRef.current.onDontAskAgainChange(checked),
      onApply: () => propsRef.current.onApply(),
      onNotNow: () => propsRef.current.onNotNow(),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
      host.replaceChildren();
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      appSettings: props.appSettings,
      vaultSettings: props.vaultSettings,
      conflicts: props.conflicts,
      readyKeys: props.readyKeys,
      conflictKeys: props.conflictKeys,
      dontAskAgain: props.dontAskAgain,
      busy: props.busy,
      error: props.error,
      className: props.className,
      onDontAskAgainChange: (checked) =>
        propsRef.current.onDontAskAgainChange(checked),
      onApply: () => propsRef.current.onApply(),
      onNotNow: () => propsRef.current.onNotNow(),
    });
  });

  return <output ref={hostRef} />;
}
