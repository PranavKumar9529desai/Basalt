import { useEffect, useState } from "react";
import { getCurrentWindow } from "@workspace/platform";
import { WindowControls as UIWindowControls } from "@workspace/ui/components/window-controls";

/**
 * Width reserved on the right of the header band for the caption controls.
 * Obsidian's `--frame-right-space`: three 42px buttons (`.titlebar-button`
 * with `padding: 0 16px` around a 10px glyph).
 */
export const WINDOW_CONTROLS_WIDTH_PX = 126;

/**
 * Window-owned control docked at the band's trailing edge (the dock toggle).
 * The frame overlay = [control] gap(8) [captions] pr(4), so the reserved strip
 * is the caption gutter plus 40px.
 */
export const BAND_CONTROL_WIDTH_PX = 28;
export const BAND_TRAILING_GUTTER_PX = WINDOW_CONTROLS_WIDTH_PX + 4 + 8 + BAND_CONTROL_WIDTH_PX;
export const BAND_TRAILING_GUTTER_CLASS =
  "pr-[calc(var(--sat-chrome-caption-gutter)+40px)]";
/** macOS draws its own traffic lights; only the 40px inset + control is ours. */
export const BAND_TRAILING_GUTTER_MAC_PX = 40 + 8 + BAND_CONTROL_WIDTH_PX;
export const BAND_TRAILING_GUTTER_MAC_CLASS = "pr-[76px]";

function platformAttr(): string | null {
  if (typeof document === "undefined") return null;
  return document.documentElement.getAttribute("data-platform");
}

export function isWindowsPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  if (platformAttr() === "windows") return true;
  return (
    navigator.userAgent.includes("Windows") ||
    navigator.userAgent.includes("Win32") ||
    navigator.userAgent.includes("Win64") ||
    Boolean(import.meta.env.VITE_SHOW_WINDOW_CONTROLS)
  );
}

export function isLinuxPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return platformAttr() === "linux";
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  if (platformAttr() === "macos") return true;
  const hasMacPlatform =
    "platform" in navigator &&
    typeof navigator.platform === "string" &&
    navigator.platform.includes("Mac");
  return navigator.userAgent.includes("Mac") || hasMacPlatform;
}

/**
 * Shell-layer window caption controls.
 *
 * Connects the dumb `UIWindowControls` to `@workspace/platform`'s window API.
 * Renders wherever the window is frameless (Windows, Linux) or forced via
 * `VITE_SHOW_WINDOW_CONTROLS=1`; macOS keeps its native traffic lights.
 */
export function WindowControls({ className }: { className?: string } = {}) {
  const isFrameless = isWindowsPlatform() || isLinuxPlatform();
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isFrameless) return;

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
  }, [isFrameless]);

  if (!isFrameless) return null;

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
      className={className ?? "h-full"}
    />
  );
}
