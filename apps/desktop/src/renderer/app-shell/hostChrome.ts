/**
 * Imperative shell chrome controller owned by `BasaltHost` (ADR-0149 /
 * ADR-0151). Mounts native WindowControls, StatusBar, VaultProfile, and
 * VaultSplash directly onto host DOM slots with zero React runtime imports.
 */
import type { CommandService } from "@workspace/commands/pure";
import { createIconSvg } from "@workspace/icons";
import type { EndpointTables } from "@workspace/platform";
import basaltMarkUrl from "../assets/branding/basalt-mark.svg";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { AppRuntime } from "./appRuntime";
import { createSplashFrameElements, type SplashFrameElements } from "./hostDom";
import type { OverlayHost } from "./overlayHost";
import type { ZoomIndicatorSource } from "./hudChrome";
import {
  mountStatusBar,
  type StatusBarHandle,
  type StatusBarSources,
} from "./statusBarController";
import { mountVaultProfile, type VaultProfileHandle } from "./vaultProfileController";
import {
  mountAppWindowControls,
  type AppWindowControlsHandle,
} from "./windowControlsController";

export interface VaultSplashHandle {
  readonly element: HTMLDivElement;
  update(next: { isIndexing?: boolean; status?: string | null }): void;
  destroy(): void;
}

function createSplashActionButton(params: {
  iconName: "folder" | "plus";
  iconWrapClass: string;
  title: string;
  subtitle: string;
  disabled: boolean;
  onClick: () => void;
}): VanillaControl<VanillaButtonOptions> {
  const btn = mountVanillaButton({
    type: "button",
    ariaLabel: params.title,
    disabled: params.disabled,
    className:
      "group flex h-auto w-full items-center gap-3.5 rounded-none px-4 py-3.5 text-left whitespace-normal hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_5%,transparent)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--sat-control-focus-ring)] disabled:opacity-40 disabled:pointer-events-none",
    onClick: params.onClick,
  });

  const iconWrap = document.createElement("span");
  iconWrap.className = params.iconWrapClass;
  const leadIcon = createIconSvg(params.iconName, { size: 18, stroke: 1.75 });
  if (leadIcon) {
    leadIcon.setAttribute("aria-hidden", "true");
    iconWrap.appendChild(leadIcon);
  }

  const textWrap = document.createElement("span");
  textWrap.className = "min-w-0 flex-1";
  const titleEl = document.createElement("span");
  titleEl.className = "block sat-type-body font-semibold text-[var(--sat-text-primary)]";
  titleEl.textContent = params.title;
  const subtitleEl = document.createElement("span");
  subtitleEl.className = "block sat-type-compact text-[var(--sat-text-muted)]";
  subtitleEl.textContent = params.subtitle;
  textWrap.append(titleEl, subtitleEl);

  const chevron = createIconSvg("chevron-right", { size: 16 });
  if (chevron) {
    chevron.setAttribute("aria-hidden", "true");
    chevron.setAttribute(
      "class",
      "shrink-0 text-[var(--sat-text-faint)] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[var(--sat-text-secondary)]",
    );
    btn.element.append(iconWrap, textWrap, chevron);
  } else {
    btn.element.append(iconWrap, textWrap);
  }
  return btn;
}

export function mountNativeVaultSplash(options: {
  readonly isIndexing: boolean;
  readonly status: string | null;
  readonly onOpenVault: () => void;
  readonly onCreateVault: () => void;
}): VaultSplashHandle {
  let isIndexing = options.isIndexing;
  let status = options.status;
  let destroyed = false;

  const root = document.createElement("div");
  root.setAttribute("data-basalt-vault-splash", "");
  root.className =
    "relative flex flex-col items-center justify-center flex-1 w-full h-full min-h-screen overflow-hidden select-none bg-[var(--sat-surface-1)]";

  const center = document.createElement("div");
  center.className =
    "relative z-10 flex flex-col items-center justify-center w-full max-w-2xl px-6 gap-8";

  const hero = document.createElement("div");
  hero.className = "relative flex flex-col items-center gap-6 text-center";

  const glowWrap = document.createElement("div");
  glowWrap.setAttribute("aria-hidden", "true");
  glowWrap.className =
    "absolute -top-24 left-1/2 h-[420px] w-[660px] -translate-x-1/2 rounded-full pointer-events-none select-none transition-opacity duration-700 ease-out -z-10";
  glowWrap.style.background =
    "radial-gradient(ellipse at 50% 42%, color-mix(in oklch, var(--sat-accent-primary) 20%, transparent) 0%, color-mix(in oklch, var(--sat-accent-strong) 5%, transparent) 55%, transparent 78%)";
  glowWrap.style.opacity = "0";

  const markWrap = document.createElement("div");
  markWrap.className = "transition-all duration-500 ease-out";
  markWrap.style.opacity = "0";
  markWrap.style.transform = "translateY(8px)";
  const markImg = document.createElement("img");
  markImg.src = basaltMarkUrl;
  markImg.width = 208;
  markImg.height = 208;
  markImg.alt = "Basalt Emblem";
  markImg.draggable = false;
  markImg.className = "w-52 h-52 inline-block select-none shrink-0";
  markWrap.appendChild(markImg);

  const wordmarkEl = document.createElement("div");
  wordmarkEl.setAttribute("aria-label", "Basalt");
  wordmarkEl.className =
    "sat-type-display font-bold tracking-[0.28em] uppercase text-[var(--sat-text-primary)] transition-all duration-500 ease-out";
  wordmarkEl.style.opacity = "0";
  wordmarkEl.style.transform = "translateY(6px)";
  wordmarkEl.style.transitionDelay = "80ms";
  wordmarkEl.textContent = "Basalt";

  const tagline = document.createElement("p");
  tagline.className =
    "font-mono sat-type-compact tracking-[0.28em] uppercase text-[var(--sat-text-muted)] transition-opacity duration-500 ease-out";
  tagline.style.opacity = "0";
  tagline.style.transitionDelay = "160ms";
  tagline.textContent = "High-Performance Markdown Workspace";

  hero.append(glowWrap, markWrap, wordmarkEl, tagline);

  const listCard = document.createElement("div");
  listCard.className =
    "w-full max-w-[560px] overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-all duration-500 ease-out";
  listCard.style.opacity = "0";
  listCard.style.transform = "translateY(10px)";
  listCard.style.transitionDelay = "240ms";

  const openBtn = createSplashActionButton({
    iconName: "folder",
    iconWrapClass:
      "grid size-9 shrink-0 place-items-center rounded-[var(--sat-radius-md)] bg-[color-mix(in_oklch,var(--sat-accent-fill)_14%,transparent)] text-[var(--sat-accent-fill)]",
    title: "Open Existing Vault",
    subtitle: "Choose a folder containing your Markdown files.",
    disabled: isIndexing,
    onClick: options.onOpenVault,
  });

  const divider = document.createElement("div");
  divider.className = "mx-4 h-px bg-[var(--sat-layout-divider)]";

  const createBtn = createSplashActionButton({
    iconName: "plus",
    iconWrapClass:
      "grid size-9 shrink-0 place-items-center rounded-[var(--sat-radius-md)] bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]",
    title: "Create New Vault",
    subtitle: "Create a new empty workspace in a new folder.",
    disabled: isIndexing,
    onClick: options.onCreateVault,
  });

  listCard.append(openBtn.element, divider, createBtn.element);

  const statusSlot = document.createElement("div");
  statusSlot.className = "min-h-[28px] flex items-center justify-center";

  const renderStatus = () => {
    statusSlot.replaceChildren();
    if (isIndexing) {
      const pill = document.createElement("div");
      pill.className =
        "flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[var(--sat-surface-2)] border border-[var(--sat-accent-primary)]/30 text-[var(--sat-accent-primary)] shadow-sm animate-pulse";
      const spinner = document.createElement("span");
      spinner.setAttribute("aria-hidden", "true");
      spinner.className =
        "inline-block size-4 rounded-full border-2 border-[var(--sat-accent-primary)]/30 border-t-[var(--sat-accent-primary)] animate-spin";
      const label = document.createElement("span");
      label.className = "sat-type-compact font-mono tracking-wide";
      label.textContent = status ?? "Indexing vault…";
      pill.append(spinner, label);
      statusSlot.appendChild(pill);
    } else if (status) {
      const err = document.createElement("p");
      err.className = "sat-type-compact text-[var(--sat-state-danger)] max-w-md text-center";
      err.textContent = status;
      statusSlot.appendChild(err);
    }
  };
  renderStatus();

  center.append(hero, listCard, statusSlot);

  // Two-layer CSS polygon horizon silhouette using theme surface tokens.
  const horizonWrap = document.createElement("div");
  horizonWrap.setAttribute("aria-hidden", "true");
  horizonWrap.className =
    "absolute bottom-0 left-0 right-0 w-full h-32 md:h-44 pointer-events-none select-none transition-opacity duration-700 ease-out";
  horizonWrap.style.opacity = "0";

  const horizonGlow = document.createElement("div");
  horizonGlow.className = "absolute inset-0";
  horizonGlow.style.background =
    "linear-gradient(to top, color-mix(in oklch, var(--sat-accent-primary) 8%, transparent), transparent)";

  const ridgeBack = document.createElement("div");
  ridgeBack.className = "absolute inset-0";
  ridgeBack.style.background =
    "linear-gradient(to bottom, var(--sat-surface-2), var(--sat-surface-1))";
  ridgeBack.style.opacity = "0.85";
  ridgeBack.style.clipPath =
    "polygon(0% 100%, 0% 65%, 11% 52%, 25% 70%, 38% 42%, 50% 62%, 62% 38%, 76% 68%, 89% 50%, 100% 60%, 100% 100%)";

  const ridgeFront = document.createElement("div");
  ridgeFront.className = "absolute inset-0";
  ridgeFront.style.background =
    "linear-gradient(to bottom, var(--sat-surface-3), var(--sat-surface-1))";
  ridgeFront.style.opacity = "0.95";
  ridgeFront.style.clipPath =
    "polygon(0% 100%, 0% 80%, 9% 65%, 19% 85%, 29% 60%, 41% 82%, 53% 65%, 66% 88%, 78% 62%, 90% 80%, 100% 72%, 100% 100%)";

  horizonWrap.append(horizonGlow, ridgeBack, ridgeFront);
  root.append(center, horizonWrap);

  const rafId =
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(() => {
          if (destroyed) return;
          glowWrap.style.opacity = "1";
          markWrap.style.opacity = "1";
          markWrap.style.transform = "translateY(0)";
          wordmarkEl.style.opacity = "1";
          wordmarkEl.style.transform = "translateY(0)";
          tagline.style.opacity = "0.85";
          listCard.style.opacity = "1";
          listCard.style.transform = "translateY(0)";
          horizonWrap.style.opacity = "0.75";
        })
      : 0;

  return {
    element: root,
    update(next) {
      if (next.isIndexing !== undefined) isIndexing = next.isIndexing;
      if (next.status !== undefined) status = next.status;
      openBtn.update({ disabled: isIndexing });
      createBtn.update({ disabled: isIndexing });
      renderStatus();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      openBtn.destroy();
      createBtn.destroy();
      root.remove();
    },
  };
}

export interface HostChromeController {
  mountActive(params: {
    runtime: AppRuntime;
    frameEl: HTMLDivElement;
    captionSlot: HTMLDivElement;
    commands: CommandService;
    endpoints: EndpointTables;
    overlayHost: OverlayHost;
    onSwitchVault: (path: string) => Promise<boolean>;
    onOpenRecovered: (path: string) => void;
    statusBarSources?: StatusBarSources;
    zoomSource?: ZoomIndicatorSource;
  }): void;
  disposeActive(overlayHost: OverlayHost): void;
  mountSplash(params: {
    rootEl: HTMLElement;
    isIndexing: boolean;
    status: string | null;
    onOpenVault: () => void;
    onCreateVault: () => void;
  }): void;
  updateSplash(next: { isIndexing?: boolean; status?: string | null }): void;
  disposeSplash(): void;
}

export function createHostChromeController(): HostChromeController {
  let windowControls: AppWindowControlsHandle | null = null;
  let statusBar: StatusBarHandle | null = null;
  let vaultProfile: VaultProfileHandle | null = null;
  let vaultProfileHostEl: HTMLElement | null = null;
  let stopVaultProfileSync: (() => void) | null = null;

  let splashFrame: SplashFrameElements | null = null;
  let splashControls: AppWindowControlsHandle | null = null;
  let splashView: VaultSplashHandle | null = null;

  const disposeActive = (overlayHost: OverlayHost) => {
    overlayHost.disconnectVaultHuds();
    stopVaultProfileSync?.();
    stopVaultProfileSync = null;
    vaultProfile?.destroy();
    vaultProfile = null;
    vaultProfileHostEl = null;
    statusBar?.destroy();
    statusBar = null;
    windowControls?.destroy();
    windowControls = null;
  };

  const disposeSplash = () => {
    splashView?.destroy();
    splashView = null;
    splashControls?.destroy();
    splashControls = null;
    splashFrame?.frameEl.remove();
    splashFrame = null;
  };

  return {
    mountActive(params) {
      disposeActive(params.overlayHost);

      const controls = mountAppWindowControls();
      windowControls = controls;
      if (controls.element) params.captionSlot.appendChild(controls.element);

      const bar = mountStatusBar({
        app: params.runtime.app,
        commands: params.commands,
        ...params.statusBarSources,
      });
      statusBar = bar;
      params.frameEl.appendChild(bar.element);

      const syncVaultProfile = () => {
        const targetEl = params.runtime.workspace.leftSplit.vaultProfileEl;
        if (!targetEl || !params.runtime.vaultPath) {
          vaultProfile?.destroy();
          vaultProfile = null;
          vaultProfileHostEl = null;
          return;
        }
        if (vaultProfile && vaultProfileHostEl === targetEl) {
          vaultProfile.update({ vaultPath: params.runtime.vaultPath });
          return;
        }
        vaultProfile?.destroy();
        const handle = mountVaultProfile({
          vaultPath: params.runtime.vaultPath,
          commands: params.commands,
          endpoints: params.endpoints,
          onSwitchVault: params.onSwitchVault,
        });
        vaultProfile = handle;
        vaultProfileHostEl = targetEl;
        targetEl.appendChild(handle.element);
      };
      syncVaultProfile();
      stopVaultProfileSync = params.runtime.app.events.on(
        "workspace:layout-changed",
        syncVaultProfile,
      );

      params.overlayHost.connectVaultHuds({
        vault: params.runtime.app.vault,
        onOpenRecovered: params.onOpenRecovered,
        zoomSource: params.zoomSource,
      });
    },
    disposeActive,
    mountSplash(params) {
      if (splashFrame) {
        splashView?.update({
          isIndexing: params.isIndexing,
          status: params.status,
        });
        return;
      }
      const frame = createSplashFrameElements();
      const controls = mountAppWindowControls();
      if (controls.element) frame.captionSlot.appendChild(controls.element);
      const view = mountNativeVaultSplash({
        isIndexing: params.isIndexing,
        status: params.status,
        onOpenVault: params.onOpenVault,
        onCreateVault: params.onCreateVault,
      });
      frame.bodyEl.appendChild(view.element);
      params.rootEl.appendChild(frame.frameEl);
      splashFrame = frame;
      splashControls = controls;
      splashView = view;
    },
    updateSplash(next) {
      splashView?.update(next);
    },
    disposeSplash,
  };
}
