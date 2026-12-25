import { useKeybindingService } from "@workspace/keybindings/react";
import { useLayoutEffect, useRef } from "react";

import {
  mountCommandPalette,
  type CommandPaletteHandle,
} from "./CommandPalette.native";

/**
 * Compatibility host for the unowned Overlays lazy import; the native palette
 * lifecycle lives in CommandPalette.native.ts (wrapper cleanup deferred to #647).
 */
export function CommandPalette() {
  const keybindingService = useKeybindingService();
  const handleRef = useRef<CommandPaletteHandle | null>(null);
  useLayoutEffect(() => {
    const handle = mountCommandPalette({ keybindingService });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [keybindingService]);
  return null;
}
