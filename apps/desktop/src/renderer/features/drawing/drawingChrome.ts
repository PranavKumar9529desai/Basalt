import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaMenu,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaMenu,
  type VanillaMenuEntry,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { DrawingViewMode } from "./types";

export interface DrawingHeaderActionsOptions {
  readonly viewMode: DrawingViewMode;
  readonly onToggleViewMode: () => void;
  readonly onExportSvg: () => void;
  readonly onExportPng: () => void;
  readonly onZoomToFit?: () => void;
  readonly onLoadLibraryFromUrl?: () => void;
}

export interface DrawingHeaderActionsHandle {
  readonly element: HTMLDivElement;
  readonly trigger: HTMLElement | null;
  update(next: Partial<DrawingHeaderActionsOptions>): void;
  destroy(): void;
}

const HEADER_WRAPPER_CLASS =
  "pointer-events-auto absolute top-[72px] right-3 z-30";
const TRIGGER_CLASS =
  "inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 text-[var(--sat-text-secondary)] transition-colors hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] active:bg-[var(--sat-wash-active)]";
const MENU_CLASS =
  "z-50 min-w-[190px] max-w-[min(20rem,calc(100vw-1.5rem))] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";
const BUTTON_BASE =
  "inline-flex cursor-pointer items-center justify-center gap-1 rounded-md border border-transparent px-2 sat-type-body transition-colors disabled:pointer-events-none disabled:opacity-50";
const BANNER_BUTTON_CLASS =
  "h-6 px-2 sat-type-compact font-medium";

function icon(name: string, className?: string): SVGSVGElement | null {
  return createIconSvg(name, { size: 13, stroke: 1.75, className });
}

function buildHeaderItems(
  options: DrawingHeaderActionsOptions,
): VanillaMenuEntry[] {
  const toggleLabel = options.viewMode === "canvas" ? "Raw Markdown" : "Canvas";
  const toggleIcon = icon(
    options.viewMode === "canvas" ? "code" : "palette",
    "shrink-0",
  );
  if (options.viewMode !== "canvas") {
    return [
      {
        value: "toggle-view-mode",
        label: toggleLabel,
        icon: toggleIcon,
      },
    ];
  }
  return [
    {
      value: "toggle-view-mode",
      label: toggleLabel,
      icon: toggleIcon,
    },
    { value: "zoom-to-fit", label: "Zoom to fit", icon: icon("maximize", "shrink-0") },
    { kind: "separator", id: "drawing-export-sep" },
    { value: "export-svg", label: "Export SVG", icon: icon("download", "shrink-0") },
    { value: "export-png", label: "Export PNG", icon: icon("photo", "shrink-0") },
    { kind: "separator", id: "drawing-library-sep" },
    {
      value: "load-library",
      label: "Load from URL",
      icon: icon("link", "shrink-0"),
    },
  ];
}

export function mountDrawingHeaderActions(
  options: DrawingHeaderActionsOptions,
): DrawingHeaderActionsHandle {
  let current: DrawingHeaderActionsOptions = { ...options };
  let destroyed = false;

  const wrapper = document.createElement("div");
  wrapper.className = HEADER_WRAPPER_CLASS;
  wrapper.setAttribute("data-drawing-header-actions", "");

  let menu!: VanillaMenu;
  menu = mountVanillaMenu({
    ariaLabel: "Drawing settings",
    triggerClassName: TRIGGER_CLASS,
    triggerAttributes: {
      type: "button",
      "data-drawing-settings-trigger": "",
    },
    className: MENU_CLASS,
    side: "bottom",
    align: "end",
    sideOffset: 6,
    items: buildHeaderItems(current),
    onOpenChange: (open) => menu.setOpen(open),
    onAction: (value) => {
      menu.setOpen(false);
      if (destroyed) return;
      if (value === "toggle-view-mode") current.onToggleViewMode();
      else if (value === "zoom-to-fit") current.onZoomToFit?.();
      else if (value === "export-svg") current.onExportSvg();
      else if (value === "export-png") current.onExportPng();
      else if (value === "load-library") current.onLoadLibraryFromUrl?.();
    },
  });

  if (menu.trigger) {
    const glyph = createIconSvg("settings", {
      size: 15,
      stroke: 1.75,
    });
    if (glyph) menu.trigger.appendChild(glyph);
    wrapper.appendChild(menu.trigger);
  }
  const refreshTriggerExpanded = () => {
    const open = Boolean(
      (menu.instance.get() as { open?: boolean }).open,
    );
    menu.trigger?.setAttribute("aria-expanded", String(open));
  };
  const unsubscribeExpanded = menu.instance.subscribe(refreshTriggerExpanded);
  refreshTriggerExpanded();

  return {
    element: wrapper,
    get trigger() {
      return menu.trigger;
    },
    update(next) {
      if (destroyed) return;
      const viewModeChanged =
        next.viewMode !== undefined && next.viewMode !== current.viewMode;
      current = { ...current, ...next };
      if (viewModeChanged) {
        menu.update({ items: buildHeaderItems(current) });
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsubscribeExpanded();
      menu.destroy();
      wrapper.remove();
    },
  };
}

export interface DrawingConflictBannerOptions {
  readonly onKeepMine: () => void;
  readonly onReload: () => void;
}

export interface DrawingBannerHandle {
  readonly element: HTMLDivElement;
  destroy(): void;
}

function makeBannerButton(
  label: string,
  className: string,
  onClick: () => void,
): VanillaControl<VanillaButtonOptions> {
  const button = mountVanillaButton({
    type: "button",
    className: `${BUTTON_BASE} ${BANNER_BUTTON_CLASS} ${className}`,
    onClick: () => onClick(),
  });
  button.element.textContent = label;
  return button;
}

export function mountDrawingConflictBanner(
  options: DrawingConflictBannerOptions,
): DrawingBannerHandle {
  const element = document.createElement("div");
  element.setAttribute("role", "alert");
  element.setAttribute("data-drawing-conflict-banner", "");
  element.className =
    "flex shrink-0 items-center gap-3 border-b border-[var(--sat-state-danger)] bg-[color-mix(in_oklch,var(--sat-state-danger) 18%,var(--sat-surface-2))] px-3 py-2 sat-type-body text-[var(--sat-text-primary)]";

  const text = document.createElement("span");
  text.className = "flex-1 sat-type-compact leading-snug";
  text.textContent =
    "File changed externally. Keep your edits or reload from disk?";

  const keep = makeBannerButton(
    "Keep mine",
    "border-transparent bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:opacity-90",
    () => options.onKeepMine(),
  );
  const reload = makeBannerButton(
    "Reload from disk",
    "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
    () => options.onReload(),
  );
  element.append(text, keep.element, reload.element);

  return {
    element,
    destroy() {
      keep.destroy();
      reload.destroy();
      element.remove();
    },
  };
}

export interface DrawingActionBannerOptions {
  readonly message: string;
  readonly tone?: "info" | "error";
  readonly onDismiss: () => void;
}

export interface DrawingActionBannerHandle {
  readonly element: HTMLDivElement;
  update(next: {
    readonly message?: string;
    readonly tone?: "info" | "error";
  }): void;
  destroy(): void;
}

export function mountDrawingActionBanner(
  options: DrawingActionBannerOptions,
): DrawingActionBannerHandle {
  let tone = options.tone ?? "error";
  const element = document.createElement("div");
  element.setAttribute("data-drawing-action-banner", tone);
  element.className = "flex shrink-0 items-center gap-3 border-b px-3 py-2 sat-type-compact text-[var(--sat-text-primary)]";

  const text = document.createElement("span");
  text.className = "flex-1 leading-snug";
  text.textContent = options.message;

  const dismiss = makeBannerButton(
    "Dismiss",
    "border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
    () => options.onDismiss(),
  );
  element.append(text, dismiss.element);

  const syncTone = () => {
    element.setAttribute("role", tone === "error" ? "alert" : "status");
    element.setAttribute("data-drawing-action-banner", tone);
    element.className =
      tone === "error"
        ? "flex shrink-0 items-center gap-3 border-b px-3 py-2 sat-type-compact text-[var(--sat-text-primary)] border-[var(--sat-state-danger)] bg-[color-mix(in_oklch,var(--sat-state-danger) 14%,var(--sat-surface-2))]"
        : "flex shrink-0 items-center gap-3 border-b px-3 py-2 sat-type-compact text-[var(--sat-text-primary)] border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]";
  };
  syncTone();

  return {
    element,
    update(next) {
      if (next.message !== undefined) text.textContent = next.message;
      if (next.tone !== undefined && next.tone !== tone) {
        tone = next.tone;
        syncTone();
      }
    },
    destroy() {
      dismiss.destroy();
      element.remove();
    },
  };
}
