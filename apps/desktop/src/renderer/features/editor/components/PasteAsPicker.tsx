import { useLayoutEffect, useRef } from "react";

import {
  mountPasteAsPicker,
  type PasteAsPickerHandle,
} from "./PasteAsPicker.native";

/**
 * Managed paste-as chooser anchored at the paste point (ADR-0151). Thin React
 * adapter over `mountPasteAsPicker` for the overlay host (wrapper cleanup
 * deferred to #647).
 *
 * `showProvenance` is the shell's `pasteShowProvenance` setting: this feature
 * may not import the settings feature, so the shell hands it in.
 */
export function PasteAsPicker({
  showProvenance = true,
}: {
  showProvenance?: boolean;
}) {
  const handleRef = useRef<PasteAsPickerHandle | null>(null);
  const optionsRef = useRef({ showProvenance });
  optionsRef.current = { showProvenance };

  useLayoutEffect(() => {
    const handle = mountPasteAsPicker({
      showProvenance: optionsRef.current.showProvenance,
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({ showProvenance });
  }, [showProvenance]);

  return null;
}
