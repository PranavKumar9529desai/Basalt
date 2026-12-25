/**
 * Native shell-layer window caption controls controller (ADR-0149 / ADR-0151).
 * Connects the pure `mountWindowControls` DOM primitive to `@workspace/platform`
 * window APIs with zero React dependencies.
 */
import { getCurrentWindow } from "@workspace/platform";
import {
  mountWindowControls,
  type WindowControlsHandle,
} from "@workspace/ui/components/window-controls";
import { getSharedEndpoints } from "../shared/session/bootTransport";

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

export interface AppWindowControlsHandle {
  readonly element: HTMLDivElement | null;
  update(options: { className?: string }): void;
  destroy(): void;
}

export function mountAppWindowControls(
  options: { readonly className?: string } = {},
): AppWindowControlsHandle {
  const isFrameless = isWindowsPlatform() || isLinuxPlatform();
  if (!isFrameless) {
    return {
      element: null,
      update() {},
      destroy() {},
    };
  }

  let destroyed = false;
  const win = getCurrentWindow(getSharedEndpoints());
  const controls: WindowControlsHandle = mountWindowControls({
    isMaximized: false,
    className: options.className ?? "h-full",
    onMinimize: () => {
      void win.minimize();
    },
    onMaximize: () => {
      void win.toggleMaximize();
    },
    onClose: () => {
      void win.close();
    },
  });

  void win.isMaximized().then((max) => {
    if (!destroyed) controls.update({ isMaximized: max });
  });

  const unlistenPromise = win.onResized(async () => {
    const max = await win.isMaximized();
    if (!destroyed) controls.update({ isMaximized: max });
  });

  return {
    element: controls.element,
    update(next) {
      controls.update({ className: next.className ?? "h-full" });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      controls.destroy();
      void unlistenPromise.then((unlisten) => unlisten());
    },
  };
}
