import { dockToggleSvg } from "@workspace/ui/components/icons";
import type { DisposableStore } from "@workspace/utils";
import { createDomElement } from "./WorkspaceItem";

export interface DockToggleControl {
  readonly el: HTMLButtonElement;
  refresh(expanded: boolean): void;
}

/**
 * Create a dock collapse/expand toggle button with Obsidian's animated-bar
 * panel icon and `data-workspace-control` attribute for DOM hit-testing and
 * chrome telemetry.
 */
export function createDockToggleControl(options: {
  side: "left" | "right";
  className: string;
  initialExpanded: boolean;
  store: DisposableStore;
  onClick: () => void;
}): DockToggleControl {
  const el = createDomElement("button", options.className);
  el.type = "button";
  el.dataset.workspaceControl = `dock-${options.side}`;
  el.setAttribute("aria-label", `Toggle ${options.side} dock`);
  let currentExpanded: boolean | null = null;
  options.store.addEventListener(el, "click", () => options.onClick());

  const refresh = (expanded: boolean) => {
    el.setAttribute("aria-expanded", String(expanded));
    el.setAttribute("aria-pressed", String(expanded));
    if (options.side === "right") {
      el.classList.toggle("mod-active", expanded);
    }
    if (currentExpanded !== expanded || !el.firstElementChild) {
      currentExpanded = expanded;
      el.innerHTML = dockToggleSvg(options.side, expanded, 16);
    }
  };

  refresh(options.initialExpanded);
  return { el, refresh };
}

export function isMacPlatformAttr(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-platform") === "macos"
  );
}

