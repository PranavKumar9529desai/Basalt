import type { HostUpdateController } from "@workspace/app-api";
import { createIconSvg } from "@workspace/icons";
import {
  expectSuccess,
  type AppUpdateSnapshot,
  type EndpointTables,
} from "@workspace/platform";
import {
  mountVanillaButton,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  formatVersion,
  mountUpdateCard,
  type UpdateCardHandle,
} from "./updateChangelogCard";

export {
  formatRelativeReleaseDate,
  formatVersion,
  isPlaceholderReleaseNotes,
  renderReleaseNotes,
} from "./updateChangelogCard";

const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 220;
const RING_RADIUS = 10;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const RIBBON_BUTTON_BASE =
  "workspace-ribbon-button basalt-no-drag-region sat-type-label relative outline-hidden focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--sat-control-focus-ring)] cursor-pointer";
const CARD_CLASS =
  "z-50 flex w-[340px] max-w-[340px] flex-col gap-3 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-3.5 text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-lg)] outline-hidden";

export interface MountUpdateIndicatorOptions {
  readonly controller: HostUpdateController;
  readonly endpoints: Pick<EndpointTables, "hostCommands">;
  readonly now?: () => number;
}

export interface UpdateIndicatorHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

export function isUpdateIndicatorVisible(snapshot: AppUpdateSnapshot): boolean {
  if (
    snapshot.status === "available" ||
    snapshot.status === "downloading" ||
    snapshot.status === "downloaded"
  ) {
    return true;
  }
  return snapshot.status === "error" && snapshot.availableVersion !== null;
}

interface RingParts {
  readonly element: HTMLElement;
  readonly progress: SVGElement | null;
}

function createRingCircle(className: string): {
  svg: SVGSVGElement;
  circle: SVGCircleElement;
} | null {
  const svg = createIconSvg("circle-dot", { size: 24, stroke: 1.75, className });
  if (!svg) return null;
  const circles = Array.from(svg.querySelectorAll("circle"));
  const circle =
    circles.find((item) => Number(item.getAttribute("r")) >= 10) ?? null;
  if (!circle) return null;
  for (const child of Array.from(svg.children)) {
    if (child !== circle) child.remove();
  }
  return { svg, circle };
}

function createProgressRing(): RingParts {
  const wrapper = document.createElement("span");
  wrapper.setAttribute("data-basalt-update-ring", "");
  wrapper.setAttribute("aria-hidden", "true");
  wrapper.className =
    "pointer-events-none absolute inset-0 m-auto flex h-6 w-6 items-center justify-center";
  const track = createRingCircle("absolute text-[var(--sat-surface-3)]");
  const progressRing = createRingCircle(
    "absolute -rotate-90 text-[var(--sat-accent-primary)]",
  );
  const progress = progressRing?.circle ?? null;
  if (progress) {
    progress.setAttribute("data-basalt-update-ring-progress", "");
    progress.setAttribute("stroke-dasharray", String(RING_CIRCUMFERENCE));
    progress.setAttribute("stroke-dashoffset", String(RING_CIRCUMFERENCE));
    progress.setAttribute("stroke-linecap", "round");
  }
  if (track) wrapper.appendChild(track.svg);
  if (progressRing) wrapper.appendChild(progressRing.svg);
  wrapper.style.display = "none";
  return { element: wrapper, progress };
}

function clampProgress(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function safeUrl(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function mountUpdateIndicator(
  options: MountUpdateIndicatorOptions,
): UpdateIndicatorHandle {
  const now = options.now ?? Date.now;
  const button = mountVanillaButton({
    type: "button",
    ariaLabel: "Update available",
    className: RIBBON_BUTTON_BASE,
    attributes: {
      "data-basalt-update-indicator": "",
      "data-update-state": "idle",
    },
  });
  button.element.hidden = true;
  const dotEl = document.createElement("span");
  dotEl.setAttribute("data-basalt-update-dot", "");
  dotEl.setAttribute("aria-hidden", "true");
  dotEl.className =
    "pointer-events-none absolute right-[5px] top-[4px] h-[6px] w-[6px] rounded-full bg-[var(--sat-accent-primary)]";
  const ring = createProgressRing();
  const glyph = createIconSvg("app-update", { size: 16, stroke: 2 });
  if (glyph) {
    glyph.setAttribute("data-basalt-update-glyph", "");
    button.element.appendChild(glyph);
  }
  button.element.append(ring.element, dotEl);

  let lastSnapshot: AppUpdateSnapshot = options.controller.state.get();
  let open = false;
  let pinned = false;
  let destroyed = false;
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | null = null;
  let bridgeEl: HTMLDivElement | null = null;
  let cardContentEl: HTMLDivElement | null = null;
  let card: UpdateCardHandle | null = null;

  const visible = () => isUpdateIndicatorVisible(lastSnapshot);

  const clearHoverTimer = () => {
    if (hoverTimer !== null) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
  };
  const clearCloseTimer = () => {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  };
  const clearTimers = () => {
    clearHoverTimer();
    clearCloseTimer();
  };

  const openUrl = (url: string) => {
    const safe = safeUrl(url);
    if (!safe) return;
    void options.endpoints.hostCommands
      .host_open_url({ url: safe })
      .then(expectSuccess)
      .catch((error) => {
        console.error("[UpdateIndicator] Failed to open release page:", error);
      });
  };

  const positionBridge = () => {
    if (!bridgeEl) return;
    const triggerRect = button.element.getBoundingClientRect();
    const contentRect = cardContentEl?.getBoundingClientRect();
    const contentLeft =
      contentRect && contentRect.width > 0 ? contentRect.left : triggerRect.right;
    const left = Math.min(triggerRect.right, contentLeft);
    const right = Math.max(triggerRect.right, contentLeft);
    const top = Math.min(triggerRect.top, contentRect?.top ?? triggerRect.top);
    const bottom = Math.max(
      triggerRect.bottom,
      contentRect && contentRect.height > 0
        ? contentRect.top + contentRect.height
        : triggerRect.top + 1,
    );
    bridgeEl.style.left = `${left}px`;
    bridgeEl.style.top = `${top}px`;
    bridgeEl.style.width = `${Math.max(right - left, 12)}px`;
    bridgeEl.style.height = `${Math.max(bottom - top, 1)}px`;
  };

  const ensureBridge = () => {
    if (!bridgeEl) {
      bridgeEl = document.createElement("div");
      bridgeEl.setAttribute("data-basalt-update-bridge", "");
      bridgeEl.setAttribute("aria-hidden", "true");
      bridgeEl.className = "fixed z-40";
      bridgeEl.addEventListener("pointerenter", handleCardEnter);
      bridgeEl.addEventListener("pointerleave", handleCardLeave);
    }
    if (!bridgeEl.isConnected && typeof document !== "undefined") {
      document.body.appendChild(bridgeEl);
    }
    positionBridge();
  };

  const removeBridge = () => {
    bridgeEl?.remove();
  };

  const scheduleClose = () => {
    if (closeTimer !== null) return;
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (!destroyed && open && !pinned) closeCard();
    }, HOVER_CLOSE_DELAY_MS);
  };

  const runPrimaryAction = () => {
    const snapshot = options.controller.state.get();
    if (snapshot.status === "downloading") return;
    if (!snapshot.canAutoInstall || snapshot.status === "downloaded") {
      void options.controller.installOrOpenRelease();
      return;
    }
    void options.controller.download();
  };

  const handleContentChange = (content: HTMLDivElement | null) => {
    card?.dispose();
    card = null;
    cardContentEl = content;
    if (!content) return;
    content.addEventListener("pointerenter", handleCardEnter);
    content.addEventListener("pointerleave", handleCardLeave);
    card = mountUpdateCard(content, lastSnapshot, {
      now,
      openUrl,
      runPrimary: runPrimaryAction,
    });
    positionBridge();
  };

  const popover = mountVanillaPopover({
    triggerEl: button.element,
    open: false,
    side: "right",
    align: "end",
    sideOffset: 10,
    collisionPadding: 12,
    initialFocus: "none",
    dismissible: true,
    className: CARD_CLASS,
    contentAttributes: {
      "data-basalt-update-card": "",
      "aria-label": "Update details",
    },
    onOpenChange: (nextOpen, details) => {
      handleOpenChange(nextOpen, details.reason);
    },
    onContentChange: handleContentChange,
  });

  function openCard(source: "hover" | "user") {
    if (destroyed || !visible()) return;
    if (open) {
      if (source === "user") pinned = true;
      return;
    }
    clearCloseTimer();
    open = true;
    pinned = source === "user";
    popover.update({ initialFocus: source === "hover" ? "none" : "content" });
    popover.setOpen(true);
    ensureBridge();
    if (popover.content) card?.sync(lastSnapshot);
  }

  function closeCard() {
    clearTimers();
    pinned = false;
    if (!open) {
      removeBridge();
      return;
    }
    open = false;
    popover.setOpen(false);
    removeBridge();
  }

  function handleOpenChange(nextOpen: boolean, reason: string) {
    if (destroyed) return;
    if (!visible()) {
      popover.setOpen(false);
      return;
    }
    if (reason === "trigger-press") {
      if (open) {
        if (!pinned) {
          pinned = true;
          popover.setOpen(true);
          ensureBridge();
          return;
        }
        closeCard();
        return;
      }
      openCard("user");
      return;
    }
    if (reason === "escape-key" || reason === "outside-press" || !nextOpen) {
      closeCard();
      return;
    }
    if (nextOpen) openCard("user");
  }

  function handleTriggerEnter() {
    if (destroyed || !visible()) return;
    clearCloseTimer();
    if (open) return;
    clearHoverTimer();
    hoverTimer = setTimeout(() => {
      hoverTimer = null;
      if (!destroyed && visible() && !open) openCard("hover");
    }, HOVER_OPEN_DELAY_MS);
  }

  function handleTriggerLeave() {
    clearHoverTimer();
    if (open && !pinned) scheduleClose();
  }

  function handleCardEnter() {
    clearCloseTimer();
    clearHoverTimer();
  }

  function handleCardLeave() {
    if (open && !pinned) scheduleClose();
  }

  function handleTriggerKeydown(event: Event) {
    const key = (event as KeyboardEvent).key;
    if (key === "Escape" && open) {
      event.preventDefault();
      closeCard();
      return;
    }
    if ((key === "ArrowDown" || key === "ArrowUp") && !open) {
      event.preventDefault();
      openCard("user");
    }
  }

  button.element.addEventListener("pointerenter", handleTriggerEnter);
  button.element.addEventListener("pointerleave", handleTriggerLeave);
  button.element.addEventListener("keydown", handleTriggerKeydown);

  const render = () => {
    lastSnapshot = options.controller.state.get();
    const snapshot = lastSnapshot;
    const shown = visible();
    button.element.hidden = !shown;
    const status = snapshot.status;
    const percent = Math.round(clampProgress(snapshot.progress));
    const version = formatVersion(snapshot.availableVersion);
    let ariaLabel = "Update available";
    if (status === "downloading") {
      ariaLabel = `Downloading update ${percent}%`;
    } else if (status === "downloaded") {
      ariaLabel = `Update ${version} ready to install`;
    } else if (status === "error") {
      ariaLabel = `Update ${version} error: ${snapshot.error ?? "unknown error"}`;
    } else if (status === "available") {
      ariaLabel = `Update available: Basalt ${version}`;
    }
    const ready = status === "downloaded";
    const emphasis =
      status === "available"
        ? "text-[var(--sat-text-secondary)]"
        : status === "downloading"
          ? "text-[var(--sat-accent-primary)]"
          : status === "downloaded"
            ? "bg-[var(--sat-wash-accent)] text-[var(--sat-accent-primary)]"
            : status === "error"
              ? "text-[var(--sat-accent-red)]"
              : "";
    button.update({
      ariaLabel,
      className: `${RIBBON_BUTTON_BASE} opacity-100 ${emphasis}`,
      attributes: {
        "data-basalt-update-indicator": "",
        "data-update-state": status,
      },
    });
    button.element.dataset.updateState = status;
    button.element.classList.toggle("is-ready", ready);
    dotEl.style.display = status === "available" ? "" : "none";
    ring.element.style.display = status === "downloading" ? "" : "none";
    if (status === "downloading" && ring.progress) {
      const value = clampProgress(snapshot.progress);
      ring.progress.setAttribute(
        "stroke-dashoffset",
        String(RING_CIRCUMFERENCE * (1 - value / 100)),
      );
    }
    if (!shown && open) closeCard();
    card?.sync(snapshot);
  };

  const unsubscribe = options.controller.state.subscribe(() => render());
  render();

  return {
    element: button.element,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimers();
      unsubscribe();
      button.element.removeEventListener("pointerenter", handleTriggerEnter);
      button.element.removeEventListener("pointerleave", handleTriggerLeave);
      button.element.removeEventListener("keydown", handleTriggerKeydown);
      removeBridge();
      bridgeEl = null;
      card?.dispose();
      card = null;
      cardContentEl = null;
      popover.destroy();
      button.destroy();
      button.element.remove();
    },
  };
}
