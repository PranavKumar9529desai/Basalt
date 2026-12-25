import { useLayoutEffect, useRef } from "react";

import {
  mountFileRecoveryModal,
  type FileRecoveryModalHandle,
} from "./FileRecoveryModal.native";

export interface FileRecoveryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPath?: string | null;
  onRestored?: (path: string) => void;
}

/**
 * File recovery — thin React adapter over `mountFileRecoveryModal` for the
 * overlay host (wrapper cleanup deferred to #647). The native modal owns the
 * vault search, version timeline, reader, and restore confirmation.
 */
export function FileRecoveryModal(props: FileRecoveryModalProps) {
  const handleRef = useRef<FileRecoveryModalHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const handle = mountFileRecoveryModal({
      open: propsRef.current.open,
      initialPath: propsRef.current.initialPath,
      onOpenChange: (next) => propsRef.current.onOpenChange(next),
      onRestored: (path) => propsRef.current.onRestored?.(path),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      open: props.open,
      initialPath: props.initialPath,
      onOpenChange: (next) => propsRef.current.onOpenChange(next),
      onRestored: (path) => propsRef.current.onRestored?.(path),
    });
  });

  return null;
}
