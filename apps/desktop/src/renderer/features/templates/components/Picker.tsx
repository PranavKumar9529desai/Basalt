import { useLayoutEffect, useRef } from "react";

import { mountTemplatePicker, type TemplatePickerHandle } from "./Picker.native";

/**
 * Compatibility host for the unowned Overlays lazy import; the native picker
 * lifecycle lives in Picker.native.ts (wrapper cleanup deferred to #647).
 */
export function TemplatePicker() {
  const handleRef = useRef<TemplatePickerHandle | null>(null);
  useLayoutEffect(() => {
    const handle = mountTemplatePicker();
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);
  return null;
}
