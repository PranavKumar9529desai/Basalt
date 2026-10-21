import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WindowControls as UIWindowControls } from "@workspace/ui/components/window-controls";

/**
 * Returns true if the client environment is Windows (or explicitly forced for testing).
 */
export function isWindowsPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    navigator.userAgent.includes("Windows") ||
    navigator.userAgent.includes("Win32") ||
    navigator.userAgent.includes("Win64") ||
    Boolean(import.meta.env.VITE_SHOW_WINDOW_CONTROLS)
  );
}

/**
 * Returns true if the client environment is macOS.
 */
export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const hasMacPlatform =
    "platform" in navigator &&
    typeof navigator.platform === "string" &&
    navigator.platform.includes("Mac");
  return (
    navigator.userAgent.includes("Mac") ||
    hasMacPlatform ||
    (typeof document !== "undefined" &&
      document.documentElement.getAttribute("data-platform") === "macos")
  );
}

/**
 * Shell-layer window caption controls.
 *
 * Connects the dumb `UIWindowControls` to Tauri's `@tauri-apps/api/window` methods.
 * Only renders on Windows (frameless window caption controls) or when forced
 * via `VITE_SHOW_WINDOW_CONTROLS=1`.
 */
export function WindowControls({ className }: { className?: string } = {}) {
  const isWindows = isWindowsPlatform();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isWindows) return;

    let mounted = true;
    const win = getCurrentWindow();

    void win.isMaximized().then((max) => {
      if (mounted) setIsMaximized(max);
    });

    const unlistenPromise = win.onResized(async () => {
      const max = await win.isMaximized();
      if (mounted) setIsMaximized(max);
    });

    return () => {
      mounted = false;
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, [isWindows]);

  if (!isWindows) return null;

  const win = getCurrentWindow();

  return (
    <UIWindowControls
      isMaximized={isMaximized}
      onMinimize={() => {
        void win.minimize();
      }}
      onMaximize={() => {
        void win.toggleMaximize();
      }}
      onClose={() => {
        void win.close();
      }}
      className={className ?? "h-[36px]"}
    />
  );
}
