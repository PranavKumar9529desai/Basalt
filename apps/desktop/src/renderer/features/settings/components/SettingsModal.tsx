import { useKeybindingService } from "@workspace/keybindings/react";
import { useLayoutEffect, useRef } from "react";

import {
  mountSettingsModal,
  type SettingsModalHandle,
} from "./SettingsModal.native";

/**
 * Compatibility host for the unowned Overlays lazy import; the native modal
 * surface lives in SettingsModal.native.ts (wrapper cleanup deferred to #647).
 */
export function SettingsModal() {
  const keybindingService = useKeybindingService();
  const handleRef = useRef<SettingsModalHandle | null>(null);
  useLayoutEffect(() => {
    const handle = mountSettingsModal({ keymap: keybindingService });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [keybindingService]);
  return null;
}
