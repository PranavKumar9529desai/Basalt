import { useEffect, useRef } from "react";
import { useKeybindingService } from "@workspace/keybindings/react";
import { mountSettingsContent } from "./SettingsContent.native";

/**
 * Thin React host bridge around the native Settings content column
 * (ADR-0151). Keeps unowned `SettingsModal` (#645) compatible while section
 * headers, bodies, and declarative fields run outside React.
 */
export function SettingsContent() {
  const keymap = useKeybindingService();
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountSettingsContent(host, { keymap });
    return () => {
      handle.destroy();
    };
  }, [keymap]);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
