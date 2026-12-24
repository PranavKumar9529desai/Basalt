import { useKeybindingService } from "@workspace/keybindings/react";
import { useLayoutEffect, useRef } from "react";
import { CommandPaletteController } from "../lib/commandPaletteController";

/** Thin host for the imperative command palette controller. */
export function CommandPalette() {
  const keybindingService = useKeybindingService();
  const controllerRef = useRef<CommandPaletteController | null>(null);
  useLayoutEffect(() => {
    const controller = new CommandPaletteController({ keybindingService });
    controllerRef.current = controller;
    return () => {
      controller.destroy();
      controllerRef.current = null;
    };
  }, [keybindingService]);
  return null;
}
