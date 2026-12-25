/**
 * DOM construction for the native `GraphView` shell: toolbar buttons, dual
 * canvases, loading spinner, error retry overlay, and hover excerpt tooltip.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface GraphViewDom {
  readonly root: HTMLDivElement;
  readonly toolbar: HTMLDivElement;
  readonly wrapEl: HTMLDivElement;
  readonly glCanvas: HTMLCanvasElement;
  readonly labelCanvas: HTMLCanvasElement;
  readonly loadingEl: HTMLDivElement;
  readonly errorEl: HTMLDivElement;
  readonly errorDetail: HTMLDivElement;
  readonly tooltipEl: HTMLDivElement;
  readonly tooltipBody: HTMLDivElement;
  readonly settingsBtn: VanillaControl<VanillaButtonOptions>;
  readonly rippleBtn: VanillaControl<VanillaButtonOptions>;
  readonly resetBtn: VanillaControl<VanillaButtonOptions>;
  readonly retryBtn: VanillaControl<VanillaButtonOptions>;
  destroy(): void;
}

export interface GraphViewDomCallbacks {
  readonly onToggleSettings: () => void;
  readonly onStartRipple: () => void;
  readonly onReset: () => void;
  readonly onRetry: () => void;
}

const TOOLBAR_ICON_BTN_CLASS =
  "inline-flex size-7 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] cursor-pointer";

function makeToolbarButton(
  iconName: string,
  ariaLabel: string,
  onClick: () => void,
): VanillaControl<VanillaButtonOptions> {
  const btn = mountVanillaButton({
    type: "button",
    ariaLabel,
    className: TOOLBAR_ICON_BTN_CLASS,
    onClick,
  });
  const icon = createIconSvg(iconName, { size: 16 });
  if (icon) btn.element.appendChild(icon);
  return btn;
}

export function createGraphViewDom(
  callbacks: GraphViewDomCallbacks,
): GraphViewDom {
  const root = document.createElement("div");
  root.setAttribute("data-graph-view", "");
  root.className = "relative flex h-full w-full min-h-0 flex-col";
  root.style.backgroundColor = "var(--sat-graph-background)";

  const toolbar = document.createElement("div");
  toolbar.className =
    "absolute top-3 right-3 z-50 flex items-center gap-1 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]/95 p-1 shadow-[var(--sat-shadow-md)] backdrop-blur-sm";

  const wrapEl = document.createElement("div");
  wrapEl.className = "relative min-h-0 flex-1 overflow-hidden";
  wrapEl.style.backgroundColor = "var(--sat-graph-background)";

  const glCanvas = document.createElement("canvas");
  glCanvas.style.position = "absolute";
  glCanvas.style.inset = "0";
  glCanvas.style.width = "100%";
  glCanvas.style.height = "100%";
  glCanvas.style.background = "var(--sat-graph-background)";
  glCanvas.style.display = "block";
  glCanvas.style.cursor = "grab";

  const labelCanvas = document.createElement("canvas");
  labelCanvas.style.position = "absolute";
  labelCanvas.style.inset = "0";
  labelCanvas.style.width = "100%";
  labelCanvas.style.height = "100%";
  labelCanvas.style.pointerEvents = "none";

  const loadingEl = document.createElement("div");
  loadingEl.className =
    "pointer-events-none absolute inset-0 z-[4] flex items-center justify-center";
  const loadingInner = document.createElement("div");
  loadingInner.className =
    "flex items-center gap-2 sat-type-compact text-[var(--sat-text-muted)]";
  const spinnerEl = document.createElement("span");
  spinnerEl.setAttribute("aria-hidden", "true");
  spinnerEl.className =
    "inline-block size-4 animate-spin rounded-full border-2 border-[var(--sat-text-muted)]/30 border-t-[var(--sat-accent-primary)]";
  const loadingText = document.createElement("span");
  loadingText.textContent = "Loading graph…";
  loadingInner.append(spinnerEl, loadingText);
  loadingEl.appendChild(loadingInner);

  const errorEl = document.createElement("div");
  errorEl.hidden = true;
  errorEl.className =
    "absolute inset-0 z-[6] flex items-center justify-center p-6 text-center sat-type-body text-[var(--sat-text-primary)]";
  const errorBox = document.createElement("div");
  const errorTitle = document.createElement("div");
  errorTitle.className = "mb-1.5 font-semibold";
  errorTitle.textContent = "Graph failed to load";
  const errorDetail = document.createElement("div");
  errorDetail.className = "text-[var(--sat-text-muted)]";
  const retryBtn = mountVanillaButton({
    type: "button",
    className:
      "mt-3 inline-flex h-8 items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] cursor-pointer",
    onClick: callbacks.onRetry,
  });
  retryBtn.element.textContent = "Retry";
  errorBox.append(errorTitle, errorDetail, retryBtn.element);
  errorEl.appendChild(errorBox);

  const tooltipEl = document.createElement("div");
  tooltipEl.hidden = true;
  tooltipEl.setAttribute("data-graph-tooltip", "");
  tooltipEl.className =
    "pointer-events-none absolute z-[5] max-w-72 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 py-1.5 sat-type-compact text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)] whitespace-pre-wrap";
  const tooltipBody = document.createElement("div");
  tooltipBody.className =
    "max-h-28 overflow-hidden text-[var(--sat-text-primary)]/85";
  tooltipEl.appendChild(tooltipBody);

  wrapEl.append(glCanvas, labelCanvas, loadingEl, errorEl, tooltipEl);

  const settingsBtn = makeToolbarButton(
    "settings",
    "Graph settings",
    callbacks.onToggleSettings,
  );
  const rippleBtn = makeToolbarButton(
    "wand",
    "Start radial ripple animation",
    callbacks.onStartRipple,
  );
  const resetBtn = makeToolbarButton(
    "rotate",
    "Restore default settings",
    callbacks.onReset,
  );
  toolbar.append(settingsBtn.element, rippleBtn.element, resetBtn.element);
  root.append(toolbar, wrapEl);

  return {
    root,
    toolbar,
    wrapEl,
    glCanvas,
    labelCanvas,
    loadingEl,
    errorEl,
    errorDetail,
    tooltipEl,
    tooltipBody,
    settingsBtn,
    rippleBtn,
    resetBtn,
    retryBtn,
    destroy() {
      settingsBtn.destroy();
      rippleBtn.destroy();
      resetBtn.destroy();
      retryBtn.destroy();
      root.remove();
    },
  };
}
