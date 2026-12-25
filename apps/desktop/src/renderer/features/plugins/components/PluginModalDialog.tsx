import { useLayoutEffect, useRef } from "react";
import {
  mountPluginModalDialog,
  type PluginModalDialogHandle,
} from "./PluginModalDialog.native";

/**
 * PluginModalDialog — surfaces modal dialogs triggered by WASM plugins calling
 * `ui::show_modal(title, body)`. Thin React adapter over
 * `mountPluginModalDialog` (wrapper cleanup deferred to #647).
 */
export function PluginModalDialog() {
  const handleRef = useRef<PluginModalDialogHandle | null>(null);

  useLayoutEffect(() => {
    const handle = mountPluginModalDialog();
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  return null;
}
