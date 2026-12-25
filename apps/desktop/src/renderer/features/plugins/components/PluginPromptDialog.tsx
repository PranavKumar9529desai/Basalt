import { useLayoutEffect, useRef } from "react";
import {
  mountPluginPromptDialog,
  type PluginPromptDialogHandle,
} from "./PluginPromptDialog.native";

/**
 * PluginPromptDialog — single-line input prompt requested by a WASM plugin via
 * `ui::prompt(title, placeholder)` (WIT 0.2.0). Thin React adapter over
 * `mountPluginPromptDialog` (wrapper cleanup deferred to #647).
 */
export function PluginPromptDialog() {
  const handleRef = useRef<PluginPromptDialogHandle | null>(null);

  useLayoutEffect(() => {
    const handle = mountPluginPromptDialog();
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  return null;
}
