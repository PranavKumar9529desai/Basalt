import { useLayoutEffect, useRef } from "react";
import {
  mountIndexingToast,
  type IndexingToastHandle,
} from "./IndexingToast.native";

export interface IndexingToastProps {
  total: number;
  indexed: number;
  percentage: number;
  isComplete: boolean;
  onDismiss?: () => void;
  className?: string;
}

/**
 * Thin React adapter over `mountIndexingToast` for remaining legacy callers
 * (wrapper cleanup deferred to #647).
 */
export function IndexingToast(props: IndexingToastProps) {
  const hostRef = useRef<HTMLOutputElement | null>(null);
  const handleRef = useRef<IndexingToastHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountIndexingToast(host, {
      total: propsRef.current.total,
      indexed: propsRef.current.indexed,
      percentage: propsRef.current.percentage,
      isComplete: propsRef.current.isComplete,
      className: propsRef.current.className,
      onDismiss: () => propsRef.current.onDismiss?.(),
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
      total: props.total,
      indexed: props.indexed,
      percentage: props.percentage,
      isComplete: props.isComplete,
      className: props.className,
      onDismiss: () => propsRef.current.onDismiss?.(),
    });
  });

  return <output ref={hostRef} />;
}
