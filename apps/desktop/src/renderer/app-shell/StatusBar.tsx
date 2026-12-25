import { useLayoutEffect, useRef } from "react";
import { useKeybindingService } from "@workspace/keybindings/react";
import type { App } from "../shared/app";
import { mountStatusBar, type StatusBarHandle } from "./statusBarController";

export interface StatusBarProps {
  /** Live app hub, injected by the workspace host that mounts the bar. */
  app?: App;
}

/**
 * Thin React adapter over the native `mountStatusBar` controller for
 * remaining legacy/test React surfaces.
 */
export function StatusBar({ app }: StatusBarProps = {}) {
  const commands = useKeybindingService().getCommandService();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<StatusBarHandle | null>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountStatusBar({ app, commands });
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [app, commands]);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
