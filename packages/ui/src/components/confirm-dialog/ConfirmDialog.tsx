import { useLayoutEffect, useRef } from "react";

import {
  mountConfirmDialog,
  type ConfirmDialogHandle,
  type ConfirmDialogOptions,
} from "./ConfirmDialog.native";

export interface ConfirmDialogProps extends ConfirmDialogOptions {}

/**
 * Thin compatibility adapter over `mountConfirmDialog` for remaining legacy
 * React callers and tests (wrapper cleanup deferred to #647).
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const handleRef = useRef<ConfirmDialogHandle | null>(null);

  useLayoutEffect(() => {
    const handle = mountConfirmDialog({
      ...propsRef.current,
      onOpenChange: (open) => propsRef.current.onOpenChange(open),
      onConfirm: () => propsRef.current.onConfirm(),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      ...props,
      onOpenChange: (open) => propsRef.current.onOpenChange(open),
      onConfirm: () => propsRef.current.onConfirm(),
    });
  });

  return null;
}
