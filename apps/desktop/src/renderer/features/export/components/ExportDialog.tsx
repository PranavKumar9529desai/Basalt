import { useLayoutEffect, useRef } from "react";

import type { PreviewDeps } from "../../search/types";
import {
  mountExportDialog,
  type ExportDialogHandle,
} from "./ExportDialog.native";

interface ExportDialogProps {
  previewDeps: PreviewDeps;
}

/**
 * Compatibility host for the unowned Overlays lazy import; the native dialog
 * lives in ExportDialog.native.ts (wrapper cleanup deferred to #647).
 */
export function ExportDialog(props: ExportDialogProps) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const handleRef = useRef<ExportDialogHandle | null>(null);

  useLayoutEffect(() => {
    const handle = mountExportDialog({
      previewDeps: propsRef.current.previewDeps,
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({ previewDeps: props.previewDeps });
  }, [props.previewDeps]);

  return null;
}
