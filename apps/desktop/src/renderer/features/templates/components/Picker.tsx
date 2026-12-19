import { useLayoutEffect, useRef } from "react";
import { TemplatePickerController } from "../lib/pickerController";

/**
 * Template picker modal (ADR-046). Lists templates from the configured
 * template folder; confirming inserts the expanded template at the cursor in
 * the active editor.
 */
export function TemplatePicker() {
  const controllerRef = useRef<TemplatePickerController | null>(null);
  useLayoutEffect(() => {
    const controller = new TemplatePickerController();
    controllerRef.current = controller;
    return () => {
      controller.destroy();
      controllerRef.current = null;
    };
  }, []);
  return null;
}
