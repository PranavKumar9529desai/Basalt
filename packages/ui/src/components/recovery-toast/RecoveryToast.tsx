import { useLayoutEffect, useRef } from "react";
import {
  mountRecoveryToast,
  type RecoveryToastHandle,
} from "./RecoveryToast.native";

export interface RecoveryToastProps {
  /** Name of the note that was restored. */
  fileName: string;
  onOpen: () => void;
  onDismiss: () => void;
  className?: string;
}

/**
 * Thin React adapter over `mountRecoveryToast` for remaining legacy callers
 * (wrapper cleanup deferred to #647).
 */
export function RecoveryToast(props: RecoveryToastProps) {
  const hostRef = useRef<HTMLOutputElement | null>(null);
  const handleRef = useRef<RecoveryToastHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountRecoveryToast(host, {
      fileName: propsRef.current.fileName,
      className: propsRef.current.className,
      onOpen: () => propsRef.current.onOpen(),
      onDismiss: () => propsRef.current.onDismiss(),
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
      fileName: props.fileName,
      className: props.className,
      onOpen: () => propsRef.current.onOpen(),
      onDismiss: () => propsRef.current.onDismiss(),
    });
  });

  return <output ref={hostRef} />;
}
