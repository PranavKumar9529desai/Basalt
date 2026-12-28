// Section 2 (#workspace): Flip tab underline, directional aperture wipes, X-Ray peek, damped split drag, scroll-scrubbed arrival.
import {
  BASALT_EASE,
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
  scheduleScrollRefresh,
} from "../lib/motion";

type ViewMode = "rendered" | "split" | "disk";

function isViewMode(value: string | undefined): value is ViewMode {
  return value === "rendered" || value === "split" || value === "disk";
}

function initWorkspace(): void {
  const section = document.querySelector<HTMLElement>("#workspace");
  if (!section) return;

  const tabsWrap = section.querySelector<HTMLElement>("[data-ws-tabs]");
  const stageWrap = section.querySelector<HTMLElement>("[data-ws-stage-wrap]");
  const stage = section.querySelector<HTMLElement>("[data-ws-stage]");
  const captionEl = section.querySelector<HTMLElement>("[data-ws-caption]");
  const captionCopy = section.querySelector<HTMLElement>("[data-ws-caption-copy]");
  const headlineEl = captionCopy?.querySelector<HTMLElement>("[data-ws-headline]") ?? null;
  const descEl = captionCopy?.querySelector<HTMLElement>("[data-ws-desc]") ?? null;
  const replacesEl = captionEl?.querySelector<HTMLElement>("[data-ws-replaces]") ?? null;
  const docsLinkEl = captionEl?.querySelector<HTMLAnchorElement>("[data-ws-docs-link]") ?? null;
  const handleEl = section.querySelector<HTMLElement>("[data-ws-split-handle]");
  const tabIndicator = section.querySelector<HTMLElement>("[data-ws-indicator]");
  const modeThumb = section.querySelector<HTMLElement>("[data-ws-mode-thumb]");

  if (!tabsWrap || !stageWrap || !stage || !handleEl) return;
  const handle = handleEl;

  const tabs = Array.from(tabsWrap.querySelectorAll<HTMLButtonElement>("[data-ws-tab]"));
  const modeButtons = Array.from(stage.querySelectorAll<HTMLButtonElement>("[data-ws-mode]"));
  if (tabs.length === 0) return;

  const shots = new Map<number, HTMLImageElement>();
  stage.querySelectorAll<HTMLImageElement>("[data-ws-shot]").forEach((shot) => {
    const index = Number(shot.dataset.wsShot);
    if (Number.isFinite(index)) shots.set(index, shot);
  });

  const diskLayers = new Map<number, HTMLElement>();
  stage.querySelectorAll<HTMLElement>("[data-ws-disk-layer]").forEach((layer) => {
    const index = Number(layer.dataset.wsDiskLayer);
    if (Number.isFinite(index)) diskLayers.set(index, layer);
  });

  const { gsap, ScrollTrigger, Flip } = ensureGsapPlugins();

  let activeIndex = 0;
  let activeMode: ViewMode = "rendered";
  let splitPercent = 50;
  let dragging = false;
  let activePointerId: number | null = null;
  const lensState = { split: 100 };
  let lensTween: gsap.core.Tween | null = null;
  let dragQuickTo: gsap.QuickToFunc | null = null;
  let peekTl: gsap.core.Timeline | null = null;
  let peekActive = false;
  let peekConsumed = false;

  function setVisualSplit(percent: number): void {
    const clamped = Math.max(0, Math.min(100, percent));
    lensState.split = clamped;
    stage?.style.setProperty("--ws-split", `${clamped}%`);
  }

  function stopLensMotion(): void {
    if (lensTween) {
      lensTween.kill();
      lensTween = null;
    }
    if (dragQuickTo) {
      dragQuickTo.tween.kill();
      dragQuickTo = null;
    }
    gsap.killTweensOf(lensState);
  }

  function beginDragMotion(): void {
    if (prefersReducedMotion()) return;
    if (dragQuickTo) {
      dragQuickTo.tween.kill();
      dragQuickTo = null;
    }
    dragQuickTo = gsap.quickTo(lensState, "split", {
      duration: 0.14,
      ease: "power3.out",
      onUpdate: () => setVisualSplit(lensState.split),
    });
  }

  function settleLayers(layers: Map<number, HTMLElement>, active: number): void {
    for (const [index, layer] of layers) {
      gsap.killTweensOf(layer);
      gsap.set(layer, { clearProps: "opacity,transform,zIndex,clipPath" });
      layer.classList.toggle("is-active", index === active);
      layer.classList.remove("is-incoming");
    }
  }

  function crossfadeLayer(
    layers: Map<number, HTMLElement>,
    previous: number,
    next: number,
    animate: boolean,
    withScale: boolean,
  ): void {
    const nextLayer = layers.get(next);
    if (!nextLayer) return;

    if (!animate || previous === next) {
      settleLayers(layers, next);
      return;
    }

    const fromLayer = layers.get(previous);
    const forward = next > previous;

    for (const [index, layer] of layers) {
      gsap.killTweensOf(layer);
      if (index !== previous && index !== next) {
        gsap.set(layer, { clearProps: "opacity,transform,zIndex,clipPath" });
        layer.classList.remove("is-active", "is-incoming");
      }
    }

    if (fromLayer) {
      fromLayer.classList.add("is-active");
      fromLayer.classList.remove("is-incoming");
      gsap.set(fromLayer, {
        clipPath: "inset(0 0% 0 0%)",
        opacity: 1,
        zIndex: 1,
        ...(withScale ? { scale: 1 } : {}),
      });
    }

    nextLayer.classList.remove("is-active");
    nextLayer.classList.add("is-incoming");
    gsap.set(nextLayer, {
      clipPath: forward ? "inset(0 0 0 100%)" : "inset(0 100% 0 0)",
      opacity: 1,
      zIndex: 2,
      ...(withScale ? { scale: 1.02 } : {}),
    });

    const finalize = () => {
      nextLayer.classList.add("is-active");
      nextLayer.classList.remove("is-incoming");
      gsap.set(nextLayer, { clearProps: "opacity,transform,zIndex,clipPath" });
      if (fromLayer && fromLayer !== nextLayer) {
        fromLayer.classList.remove("is-active");
        gsap.set(fromLayer, { clearProps: "opacity,transform,zIndex,clipPath" });
      }
    };

    const tl = gsap.timeline({ onComplete: finalize });
    tl.to(
      nextLayer,
      {
        clipPath: "inset(0 0% 0 0%)",
        ...(withScale ? { scale: 1 } : {}),
        duration: 0.52,
        ease: BASALT_EASE,
      },
      0,
    );
    if (fromLayer && fromLayer !== nextLayer) {
      tl.to(
        fromLayer,
        {
          opacity: 0.45,
          ...(withScale ? { scale: 0.985 } : {}),
          duration: 0.52,
          ease: BASALT_EASE,
        },
        0,
      );
    }
  }

  function moveTabIndicator(next: number, animate: boolean): void {
    if (!tabIndicator) return;
    const targetTab = tabs[next];
    if (!targetTab) return;

    const alreadyThere = tabIndicator.parentElement === targetTab;
    const allow = animate && !prefersReducedMotion();

    gsap.killTweensOf(tabIndicator);
    if (!allow || alreadyThere) {
      if (!alreadyThere) targetTab.appendChild(tabIndicator);
      gsap.set(tabIndicator, { clearProps: "transform,width" });
      return;
    }

    const state = Flip.getState(tabIndicator);
    targetTab.appendChild(tabIndicator);
    Flip.from(state, {
      duration: 0.36,
      ease: BASALT_UI_EASE,
      scale: true,
    });
  }

  function updateCaption(index: number, animate: boolean): void {
    const tab = tabs[index];
    if (!tab) return;

    const applyText = () => {
      if (headlineEl) headlineEl.textContent = tab.dataset.wsHeadline ?? "";
      if (descEl) descEl.textContent = tab.dataset.wsDesc ?? "";
      if (replacesEl) replacesEl.textContent = tab.dataset.wsReplaces ?? "";
      if (docsLinkEl) docsLinkEl.setAttribute("href", tab.dataset.wsDocs ?? "#");
    };

    if (!captionCopy || !animate || prefersReducedMotion()) {
      if (captionCopy) {
        gsap.killTweensOf(captionCopy);
        gsap.set(captionCopy, { clearProps: "opacity,transform" });
      }
      applyText();
      return;
    }

    gsap.killTweensOf(captionCopy);
    applyText();
    gsap.fromTo(
      captionCopy,
      { opacity: 0, y: 8 },
      {
        opacity: 1,
        y: 0,
        duration: 0.34,
        ease: BASALT_UI_EASE,
        clearProps: "transform",
      },
    );
  }

  function selectFeature(index: number, options: { animate?: boolean; focus?: boolean } = {}): void {
    const next = Math.max(0, Math.min(tabs.length - 1, index));
    const previous = activeIndex;
    const animate = options.animate !== false && previous !== next;

    activeIndex = next;

    tabs.forEach((tab, i) => {
      const active = i === next;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
    });

    const activeTab = tabs[next];
    if (activeTab?.id) {
      stage?.setAttribute("aria-labelledby", activeTab.id);
    }

    if (options.focus && activeTab) {
      activeTab.focus();
    } else if (activeTab && tabsWrap && tabsWrap.scrollWidth > tabsWrap.clientWidth) {
      activeTab.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
    }

    const allowAnimation = animate && !prefersReducedMotion();
    moveTabIndicator(next, allowAnimation);
    updateCaption(next, allowAnimation);
    crossfadeLayer(shots, previous, next, allowAnimation, true);
    crossfadeLayer(diskLayers, previous, next, allowAnimation, false);
  }

  function moveModeThumb(targetBtn: HTMLButtonElement | undefined, animate: boolean): void {
    if (!modeThumb || !targetBtn) return;
    const alreadyThere = modeThumb.parentElement === targetBtn;
    const allow = animate && !prefersReducedMotion();

    gsap.killTweensOf(modeThumb);
    if (!allow || alreadyThere) {
      if (!alreadyThere) targetBtn.insertBefore(modeThumb, targetBtn.firstChild);
      gsap.set(modeThumb, { clearProps: "transform,width,height" });
      return;
    }

    const state = Flip.getState(modeThumb);
    targetBtn.insertBefore(modeThumb, targetBtn.firstChild);
    Flip.from(state, {
      duration: 0.28,
      ease: BASALT_UI_EASE,
      scale: false,
    });
  }

  function stopPeekTimeline(): boolean {
    const wasActive = peekActive || peekTl !== null;
    if (peekTl) {
      peekTl.kill();
      peekTl = null;
    }
    if (peekActive) {
      peekActive = false;
      stage?.classList.remove("is-peeking");
      gsap.set(handle, { clearProps: "opacity" });
    }
    return wasActive;
  }

  function interruptPeek(): void {
    peekConsumed = true;
    const wasActive = stopPeekTimeline();
    if (!wasActive) return;
    if (activeMode === "rendered") {
      stopLensMotion();
      setVisualSplit(100);
    }
    handle.hidden = activeMode !== "split";
  }

  function playXrayPeek(): void {
    if (peekConsumed || peekActive || activeMode !== "rendered" || dragging) {
      peekConsumed = true;
      return;
    }

    peekConsumed = true;
    peekActive = true;
    stopLensMotion();
    setVisualSplit(100);
    handle.hidden = false;
    stage?.classList.add("is-peeking");
    gsap.set(handle, { opacity: 0 });

    const tl = gsap.timeline({
      onComplete: () => {
        peekTl = null;
        peekActive = false;
        stage?.classList.remove("is-peeking");
        gsap.set(handle, { clearProps: "opacity" });
        setVisualSplit(100);
        if (activeMode !== "split") handle.hidden = true;
      },
    });
    peekTl = tl;

    // Pause 0.35s -> glide 100% -> 74% (0.65s) -> hold 0.65s -> glide back 74% -> 100% (0.55s)
    tl.to(handle, { opacity: 1, duration: 0.28, ease: BASALT_UI_EASE }, 0.35)
      .to(
        lensState,
        {
          split: 74,
          duration: 0.65,
          ease: BASALT_UI_EASE,
          onUpdate: () => setVisualSplit(lensState.split),
        },
        0.35,
      )
      .to(
        lensState,
        {
          split: 100,
          duration: 0.55,
          ease: BASALT_UI_EASE,
          onUpdate: () => setVisualSplit(lensState.split),
        },
        1.65,
      )
      .to(handle, { opacity: 0, duration: 0.3, ease: BASALT_UI_EASE }, 1.9);
  }

  function setMode(mode: ViewMode, options: { animate?: boolean } = {}): void {
    const previousMode = activeMode;
    activeMode = mode;
    stage?.setAttribute("data-mode", mode);

    let activeBtn: HTMLButtonElement | undefined;
    for (const button of modeButtons) {
      const isTarget = button.dataset.wsMode === mode;
      button.classList.toggle("is-active", isTarget);
      button.setAttribute("aria-pressed", isTarget ? "true" : "false");
      if (isTarget) activeBtn = button;
    }

    const animate = options.animate !== false && previousMode !== mode && !prefersReducedMotion();
    moveModeThumb(activeBtn, animate);

    const diskEl = stage?.querySelector<HTMLElement>("[data-ws-disk]");
    if (diskEl) diskEl.setAttribute("aria-hidden", mode === "rendered" ? "true" : "false");

    const targetSplit = mode === "rendered" ? 100 : mode === "disk" ? 0 : splitPercent;
    stopLensMotion();

    gsap.killTweensOf(handle);

    if (mode === "split") {
      handle.hidden = false;
      handle.setAttribute("aria-valuenow", String(Math.round(splitPercent)));
      if (animate) {
        gsap.fromTo(
          handle,
          { opacity: 0 },
          { opacity: 1, duration: 0.26, ease: BASALT_UI_EASE, clearProps: "opacity" },
        );
      } else {
        gsap.set(handle, { clearProps: "opacity" });
      }
    } else {
      handle.hidden = true;
    }

    if (!animate) {
      setVisualSplit(targetSplit);
      return;
    }

    lensTween = gsap.to(lensState, {
      split: targetSplit,
      duration: 0.44,
      ease: BASALT_UI_EASE,
      onUpdate: () => setVisualSplit(lensState.split),
      onComplete: () => {
        lensTween = null;
        setVisualSplit(targetSplit);
      },
    });
  }

  function updateSplit(value: number): void {
    if (!Number.isFinite(value)) return;
    splitPercent = Math.max(8, Math.min(92, value));
    stopLensMotion();
    setVisualSplit(splitPercent);
    handle.setAttribute("aria-valuenow", String(Math.round(splitPercent)));
  }

  function updateSplitFromPointer(value: number): void {
    if (!Number.isFinite(value)) return;
    splitPercent = Math.max(8, Math.min(92, value));
    handle.setAttribute("aria-valuenow", String(Math.round(splitPercent)));
    if (prefersReducedMotion()) {
      stopLensMotion();
      setVisualSplit(splitPercent);
      return;
    }
    if (!dragQuickTo) beginDragMotion();
    dragQuickTo?.(splitPercent);
  }

  function updateSplitFromClientX(clientX: number): void {
    const rect = stage?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    updateSplitFromPointer(((clientX - rect.left) / rect.width) * 100);
  }

  function endDrag(event: PointerEvent): void {
    if (!dragging) return;
    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    dragging = false;
    stage?.classList.remove("is-dragging");
    if (activePointerId !== null && handle.hasPointerCapture(activePointerId)) {
      handle.releasePointerCapture(activePointerId);
    }
    activePointerId = null;
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("pointerdown", interruptPeek);
    tab.addEventListener("click", () => {
      interruptPeek();
      selectFeature(index);
    });
    tab.addEventListener("keydown", (event) => {
      let target: number | null = null;
      switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
          target = (index + 1) % tabs.length;
          break;
        case "ArrowLeft":
        case "ArrowUp":
          target = (index - 1 + tabs.length) % tabs.length;
          break;
        case "Home":
          target = 0;
          break;
        case "End":
          target = tabs.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      interruptPeek();
      selectFeature(target, { focus: true });
    });
  });

  for (const button of modeButtons) {
    button.addEventListener("pointerdown", interruptPeek);
    button.addEventListener("click", () => {
      interruptPeek();
      const mode = button.dataset.wsMode;
      if (isViewMode(mode)) setMode(mode);
    });
  }

  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();

    const wasPeeking = peekActive || peekTl !== null;
    if (wasPeeking) {
      peekConsumed = true;
      stopPeekTimeline();
      if (activeMode === "rendered") {
        splitPercent = Math.max(8, Math.min(92, lensState.split));
        setMode("split", { animate: false });
      }
    } else {
      interruptPeek();
      if (activeMode === "rendered") setMode("split", { animate: false });
    }

    stopLensMotion();
    beginDragMotion();

    dragging = true;
    activePointerId = event.pointerId;
    stage.classList.add("is-dragging");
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
        next = 8;
        break;
      case "End":
        next = 92;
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
    interruptPeek();
    updateSplit(next);
  });

  section.addEventListener("keydown", interruptPeek, true);

  // Initial state
  selectFeature(0, { animate: false });
  setMode("rendered", { animate: false });

  // Butter-smooth scroll-scrubbed stage arrival + one-shot X-Ray self-demo (no pin, no opacity: 0 hide)
  const mm = gsap.matchMedia();
  mm.add("(prefers-reduced-motion: no-preference)", () => {
    const tween = gsap.fromTo(
      stageWrap,
      { y: 28, scale: 0.975 },
      {
        y: 0,
        scale: 1,
        ease: "none",
        scrollTrigger: {
          trigger: stageWrap,
          start: "top 92%",
          end: "top 32%",
          scrub: 0.5,
          invalidateOnRefresh: true,
        },
      },
    );

    const peekTrigger = ScrollTrigger.create({
      trigger: stage,
      start: "top 65%",
      once: true,
      onEnter: () => {
        playXrayPeek();
      },
    });

    return () => {
      tween.scrollTrigger?.kill();
      tween.kill();
      peekTrigger.kill();
      stopPeekTimeline();
      stopLensMotion();
      stage.classList.remove("is-peeking");
      gsap.set(handle, { clearProps: "opacity" });
      handle.hidden = activeMode !== "split";
      setVisualSplit(activeMode === "rendered" ? 100 : activeMode === "disk" ? 0 : splitPercent);
      gsap.set(stageWrap, { clearProps: "transform" });
    };
  });

  scheduleScrollRefresh();
}

initWorkspace();
