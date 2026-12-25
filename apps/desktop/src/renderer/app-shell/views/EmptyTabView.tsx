import { useKeybindingService } from "@workspace/keybindings/react";
import { useEffect, useRef } from "react";
import {
  mountEmptyTabView,
  type EmptyTabViewHandle,
} from "./EmptyTabView.native";

/**
 * Thin compatibility wrapper mounting the native `EmptyTabView.native`
 * controller until shared registration wiring switches `"empty"` to
 * `createEmptyTabBasaltView`.
 */
export function EmptyTabView() {
  const commands = useKeybindingService().getCommandService();
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<EmptyTabViewHandle | null>(null);
  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountEmptyTabView(el, {
      executeCommand: (commandId) => commandsRef.current.execute(commandId),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className="h-full w-full" />;
}
