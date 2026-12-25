import { useLayoutEffect, useRef } from "react";

import {
  mountFileRecoveryPreview,
  type FileRecoveryPreviewHandle,
} from "./FileRecoveryPreview.native";
import type { RecoveryDiffState, RecoveryPreview } from "../types";

export interface FileRecoveryPreviewProps {
  preview: RecoveryPreview;
  showDiff: boolean;
  diff: RecoveryDiffState;
  /** Timestamp of the version the diff is compared against. */
  diffFrom: string | null;
  /** Timestamp of the version being previewed. */
  diffTo: string | null;
  onRetry: () => void;
}

/**
 * Thin React adapter over `mountFileRecoveryPreview` (wrapper cleanup
 * deferred to #647).
 */
export function FileRecoveryPreview(props: FileRecoveryPreviewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<FileRecoveryPreviewHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountFileRecoveryPreview(host, {
      preview: propsRef.current.preview,
      showDiff: propsRef.current.showDiff,
      diff: propsRef.current.diff,
      diffFrom: propsRef.current.diffFrom,
      diffTo: propsRef.current.diffTo,
      onRetry: () => propsRef.current.onRetry(),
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
      preview: props.preview,
      showDiff: props.showDiff,
      diff: props.diff,
      diffFrom: props.diffFrom,
      diffTo: props.diffTo,
      onRetry: () => propsRef.current.onRetry(),
    });
  });

  return <div ref={hostRef} className="flex min-h-0 flex-1 flex-col" />;
}
