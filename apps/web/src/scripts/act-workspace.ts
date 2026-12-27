// Owned by Worker B: Act II ScrollTrigger pin, GSAP Flip active seam, and On Disk X-Ray.
import {
  BASALT_EASE,
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
} from "../lib/motion";

type ViewMode = "rendered" | "split" | "disk";

function isViewMode(value: string | undefined): value is ViewMode {
  return value === "rendered" || value === "split" || value === "disk";
}

function initWorkspaceTour(): void {
  const section = document.querySelector<HTMLElement>("#workspace");
  if (!section) return;

  const stage = section.querySelector<HTMLElement>("[data-ws-stage]");
  const rail = section.querySelector<HTMLElement>("[data-ws-rail]");
  const windowEl = section.querySelector<HTMLElement>("[data-ws-window]");
  const viewport = section.querySelector<HTMLElement>("[data-ws-viewport]");
  if (!stage || !rail || !windowEl || !viewport) return;

  const beats = Array.from(rail.querySelectorAll<HTMLButtonElement>("[data-ws-beat]"));
  if (beats.length === 0) return;

  const modeButtons = Array.from(
    windowEl.querySelectorAll<HTMLButtonElement>("[data-ws-mode]"),
  );
  const handleEl = viewport.querySelector<HTMLElement>("[data-ws-split-handle]");
  const indicator = rail.querySelector<HTMLElement>("[data-ws-indicator]");
  const filepathEl = windowEl.querySelector<HTMLElement>("[data-ws-filepath]");
  const formatEl = windowEl.querySelector<HTMLElement>("[data-ws-format]");
  const diskLabelEl = windowEl.querySelector<HTMLElement>("[data-ws-disk-label]");
  const docsLinkEl = windowEl.querySelector<HTMLAnchorElement>("[data-ws-docs-link]");
  if (!handleEl) return;
  const handle = handleEl;

  const shots = new Map<number, HTMLImageElement>();
  viewport.querySelectorAll<HTMLImageElement>("[data-ws-shot]").forEach((shot) => {
    const index = Number(shot.dataset.wsShot);
    if (Number.isFinite(index)) shots.set(index, shot);
  });

  const diskLayers = new Map<number, HTMLElement>();
  viewport.querySelectorAll<HTMLElement>("[data-ws-disk-layer]").forEach((layer) => {
    const index = Number(layer.dataset.wsDiskLayer);
    if (Number.isFinite(index)) diskLayers.set(index, layer);
  });

  const { gsap, ScrollTrigger, Flip } = ensureGsapPlugins();

  let activeIndex = 0;
  let activeMode: ViewMode = "rendered";
  let splitPercent = 52;
  let dragging = false;
  let activePointerId: number | null = null;
  let clickLock: { targetIndex: number; until: number } | null = null;
  let pinnedTrigger: InstanceType<typeof ScrollTrigger> | null = null;

  function syncBeatMetadata(index: number): void {
    const beat = beats[index];
    if (!beat) return;

    if (filepathEl) filepathEl.textContent = beat.dataset.wsBeatFilepath ?? "";
    if (formatEl) formatEl.textContent = beat.dataset.wsBeatFormat ?? "";
    if (diskLabelEl) diskLabelEl.textContent = beat.dataset.wsBeatDiskLabel ?? "";
    if (docsLinkEl) docsLinkEl.setAttribute("href", beat.dataset.wsBeatDocs ?? "#");
    if (beat.id) viewport?.setAttribute("aria-labelledby", beat.id);
  }

  function settleLayerSet(layers: Map<number, HTMLElement>, active: number): void {
    for (const [index, layer] of layers) {
      layer.style.clipPath = "";
      layer.style.opacity = "";
      layer.style.zIndex = "";
      layer.classList.toggle("is-active", index === active);
      layer.classList.remove("is-incoming");
    }
  }

  function animateWipe(
    layers: Map<number, HTMLElement>,
    previous: number,
    next: number,
    animate: boolean,
  ): void {
    const nextLayer = layers.get(next);
    if (!nextLayer) return;

    if (!animate || previous === next) {
      gsap.killTweensOf(Array.from(layers.values()));
      settleLayerSet(layers, next);
      return;
    }

    gsap.killTweensOf(Array.from(layers.values()));
    settleLayerSet(layers, previous);

    const fromLayer = layers.get(previous);
    nextLayer.classList.remove("is-active");
    nextLayer.classList.add("is-incoming");
    gsap.set(nextLayer, { clipPath: "inset(0 0 100% 0)", opacity: 1 });
    gsap.to(nextLayer, {
      clipPath: "inset(0 0 0% 0)",
      duration: 0.36,
      ease: BASALT_EASE,
      onComplete: () => {
        nextLayer.classList.add("is-active");
        nextLayer.classList.remove("is-incoming");
        gsap.set(nextLayer, { clearProps: "clipPath,opacity,zIndex" });
        fromLayer?.classList.remove("is-active");
      },
    });
  }

  function moveIndicator(next: number, animate: boolean): void {
    if (!indicator) return;
    const targetSeam = beats[next]?.querySelector<HTMLElement>("[data-ws-seam]");
    if (!targetSeam) return;

    const alreadyThere = indicator.parentElement === targetSeam;
    const allow = animate && !prefersReducedMotion();

    gsap.killTweensOf(indicator);
    gsap.set(indicator, { clearProps: "transform" });

    if (!allow) {
      if (!alreadyThere) targetSeam.appendChild(indicator);
      return;
    }
    if (alreadyThere) return;

    const state = Flip.getState(indicator);
    targetSeam.appendChild(indicator);
    Flip.from(state, { duration: 0.32, ease: BASALT_UI_EASE });
  }

  function applyActiveBeat(index: number): void {
    beats.forEach((beat, i) => {
      const active = i === index;
      beat.classList.toggle("is-active", active);
      beat.setAttribute("aria-selected", active ? "true" : "false");
      beat.tabIndex = active ? 0 : -1;
      const summaryWrap = beat.querySelector<HTMLElement>(".ws-beat__summary-wrap");
      if (summaryWrap) summaryWrap.setAttribute("aria-hidden", active ? "false" : "true");
    });
    syncBeatMetadata(index);
  }

  function selectBeat(index: number, options: { animate?: boolean } = {}): void {
    const next = Math.max(0, Math.min(beats.length - 1, index));
    const previous = activeIndex;
    const animate = options.animate !== false && previous !== next;

    activeIndex = next;
    applyActiveBeat(next);

    if (!animate) {
      settleLayerSet(shots, next);
      settleLayerSet(diskLayers, next);
      moveIndicator(next, false);
      return;
    }

    const allowAnimation = !prefersReducedMotion();
    animateWipe(shots, previous, next, allowAnimation);
    animateWipe(diskLayers, previous, next, allowAnimation);
    moveIndicator(next, allowAnimation);
  }

  function updateSplit(value: number): void {
    if (!Number.isFinite(value)) return;
    splitPercent = Math.max(0, Math.min(100, value));
    viewport?.style.setProperty("--ws-split", `${splitPercent}%`);
    handle.setAttribute("aria-valuenow", String(Math.round(splitPercent)));
  }

  function setMode(mode: ViewMode): void {
    activeMode = mode;
    viewport?.setAttribute("data-mode", mode);
    for (const button of modeButtons) {
      const active = button.dataset.wsMode === mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
    handle.hidden = mode !== "split";
    if (mode === "split") {
      handle.setAttribute("aria-valuenow", String(Math.round(splitPercent)));
    }
  }

  function jumpToBeatBand(index: number): void {
    if (!pinnedTrigger || !pinnedTrigger.isActive) return;
    const span = pinnedTrigger.end - pinnedTrigger.start;
    if (!Number.isFinite(span) || span <= 0) return;

    const targetProgress = (index + 0.5) / beats.length;
    const targetY = pinnedTrigger.start + span * targetProgress;
    clickLock = { targetIndex: index, until: performance.now() + 1400 };
    window.scrollTo({ top: targetY, behavior: "smooth" });
  }

  function activateBeat(index: number, shouldFocus: boolean): void {
    const next = Math.max(0, Math.min(beats.length - 1, index));
    selectBeat(next);
    if (shouldFocus) beats[next]?.focus();
    jumpToBeatBand(next);
  }

  beats.forEach((beat, index) => {
    beat.addEventListener("click", () => activateBeat(index, false));
    beat.addEventListener("keydown", (event) => {
      let target: number | null = null;
      switch (event.key) {
        case "ArrowDown":
        case "ArrowRight":
          target = (index + 1) % beats.length;
          break;
        case "ArrowUp":
        case "ArrowLeft":
          target = (index - 1 + beats.length) % beats.length;
          break;
        case "Home":
          target = 0;
          break;
        case "End":
          target = beats.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      activateBeat(target, true);
    });
  });

  for (const button of modeButtons) {
    button.addEventListener("click", () => {
      const mode = button.dataset.wsMode;
      if (isViewMode(mode)) setMode(mode);
    });
  }

  function updateSplitFromClientX(clientX: number): void {
    const rect = viewport?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    updateSplit(((clientX - rect.left) / rect.width) * 100);
  }

  function endDrag(event: PointerEvent): void {
    if (!dragging) return;
    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    dragging = false;
    if (activePointerId !== null && handle.hasPointerCapture(activePointerId)) {
      handle.releasePointerCapture(activePointerId);
    }
    activePointerId = null;
  }

  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    dragging = true;
    activePointerId = event.pointerId;
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort; window listeners still track the drag.
    }
    handle.focus({ preventScroll: true });
    updateSplitFromClientX(event.clientX);
  });

  window.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    updateSplitFromClientX(event.clientX);
  });
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);

  handle.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 10 : 2;
    let next = splitPercent;
    switch (event.key) {
      case "ArrowLeft":
        next -= step;
        break;
      case "ArrowRight":
        next += step;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = 100;
        break;
      case "PageUp":
        next += 10;
        break;
      case "PageDown":
        next -= 10;
        break;
      default:
        return;
    }
    event.preventDefault();
    updateSplit(next);
  });

  const cancelClickLock = () => {
    clickLock = null;
  };
  window.addEventListener("wheel", cancelClickLock, { passive: true });
  window.addEventListener("touchstart", cancelClickLock, { passive: true });
  window.addEventListener("pointerdown", cancelClickLock, { passive: true });
  window.addEventListener("keydown", cancelClickLock);

  applyActiveBeat(0);
  settleLayerSet(shots, 0);
  settleLayerSet(diskLayers, 0);
  updateSplit(splitPercent);
  setMode(activeMode);
  moveIndicator(0, false);

  const mm = gsap.matchMedia();
  mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
    const trigger = ScrollTrigger.create({
      trigger: stage,
      start: "top 86px",
      end: "+=220%",
      pin: true,
      anticipatePin: 1,
      onUpdate: (self) => {
        if (clickLock) {
          if (performance.now() < clickLock.until) return;
          clickLock = null;
        }
        const next = Math.min(beats.length - 1, Math.floor(self.progress * beats.length));
        if (next !== activeIndex) selectBeat(next);
      },
    });

    pinnedTrigger = trigger;
    const initial = Math.min(
      beats.length - 1,
      Math.floor(trigger.progress * beats.length),
    );
    if (initial !== activeIndex) selectBeat(initial, { animate: false });

    return () => {
      if (pinnedTrigger === trigger) pinnedTrigger = null;
      clickLock = null;
    };
  });
}

initWorkspaceTour();
