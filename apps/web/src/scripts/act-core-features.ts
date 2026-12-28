// Section 3 (#features): Scroll-scrubbed editorial moments & Flip-animated Quick Insert toggle.
import {
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
  scheduleScrollRefresh,
} from "../lib/motion";

function initCoreFeatures(): void {
  const section = document.querySelector<HTMLElement>("#features");
  if (!section) return;

  const stages = Array.from(section.querySelectorAll<HTMLElement>("[data-core-stage]"));
  const stepRoots = Array.from(section.querySelectorAll<HTMLElement>("[data-core-step-root]"));
  const { gsap, ScrollTrigger, Flip } = ensureGsapPlugins();

  const cancelAutoCallbacks: Array<() => void> = [];
  const autoPreviewSchedulers: Array<() => () => void> = [];

  for (const root of stepRoots) {
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-core-step-btn]"));
    const images = Array.from(root.querySelectorAll<HTMLImageElement>("[data-core-step-img]"));
    const thumb = root.querySelector<HTMLElement>("[data-core-step-thumb]");
    const pill = root.querySelector<HTMLElement>("[data-core-step-pill]");
    if (buttons.length < 2 || images.length < 2) continue;

    let activeIndex = 0;
    let userInteracted = false;
    let autoTimer: number | undefined;

    const clearAutoTimer = () => {
      if (autoTimer !== undefined) {
        window.clearTimeout(autoTimer);
        autoTimer = undefined;
      }
    };

    const settleImages = (target: number) => {
      images.forEach((img, idx) => {
        gsap.killTweensOf(img);
        gsap.set(img, { clearProps: "opacity,zIndex" });
        const isCurrent = idx === target;
        img.classList.toggle("is-active", isCurrent);
        img.classList.remove("is-incoming");
        img.setAttribute("aria-hidden", isCurrent ? "false" : "true");
      });
    };

    const moveThumb = (target: number, animate: boolean) => {
      if (!thumb) return;
      const targetBtn = buttons[target];
      if (!targetBtn) return;

      const alreadyThere = thumb.parentElement === targetBtn;
      gsap.killTweensOf(thumb);

      if (!animate || alreadyThere) {
        if (!alreadyThere) targetBtn.appendChild(thumb);
        gsap.set(thumb, { clearProps: "transform,width" });
        return;
      }

      const state = Flip.getState(thumb);
      targetBtn.appendChild(thumb);
      Flip.from(state, {
        duration: 0.34,
        ease: BASALT_UI_EASE,
        scale: true,
      });
    };

    const activateStep = (next: number, animate: boolean, focusButton: boolean) => {
      const target = Math.max(0, Math.min(buttons.length - 1, next));
      const previous = activeIndex;
      const allowMotion = animate && !prefersReducedMotion();

      activeIndex = target;

      buttons.forEach((btn, idx) => {
        const selected = idx === target;
        btn.classList.toggle("is-active", selected);
        btn.setAttribute("aria-selected", selected ? "true" : "false");
        btn.tabIndex = selected ? 0 : -1;
      });

      if (focusButton) buttons[target]?.focus({ preventScroll: true });
      moveThumb(target, allowMotion);

      if (!allowMotion || previous === target) {
        settleImages(target);
        return;
      }

      const fromImg = images[previous];
      const nextImg = images[target];
      if (!nextImg) return;

      images.forEach((img, idx) => {
        gsap.killTweensOf(img);
        if (idx !== previous && idx !== target) {
          gsap.set(img, { clearProps: "opacity,zIndex" });
          img.classList.remove("is-active", "is-incoming");
          img.setAttribute("aria-hidden", "true");
        }
      });

      if (fromImg) {
        fromImg.classList.add("is-active");
        fromImg.classList.remove("is-incoming");
        fromImg.setAttribute("aria-hidden", "true");
        gsap.set(fromImg, { opacity: 1, zIndex: 1 });
      }

      nextImg.classList.remove("is-active");
      nextImg.classList.add("is-incoming");
      nextImg.setAttribute("aria-hidden", "false");
      gsap.set(nextImg, { opacity: 0, zIndex: 2 });

      gsap.to(nextImg, {
        opacity: 1,
        duration: 0.34,
        ease: BASALT_UI_EASE,
        onComplete: () => {
          nextImg.classList.add("is-active");
          nextImg.classList.remove("is-incoming");
          gsap.set(nextImg, { clearProps: "opacity,zIndex" });
          if (fromImg && fromImg !== nextImg) {
            fromImg.classList.remove("is-active");
            gsap.set(fromImg, { clearProps: "opacity,zIndex" });
          }
        },
      });
    };

    const markInteracted = () => {
      userInteracted = true;
      clearAutoTimer();
    };

    pill?.addEventListener("pointerdown", markInteracted);

    buttons.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        markInteracted();
        if (idx !== activeIndex) activateStep(idx, true, false);
      });

      btn.addEventListener("keydown", (event) => {
        let nextIndex: number | null = null;
        if (event.key === "ArrowRight") nextIndex = (activeIndex + 1) % buttons.length;
        else if (event.key === "ArrowLeft")
          nextIndex = (activeIndex - 1 + buttons.length) % buttons.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = buttons.length - 1;

        if (nextIndex === null) return;
        event.preventDefault();
        markInteracted();
        activateStep(nextIndex, true, true);
      });
    });

    cancelAutoCallbacks.push(() => {
      clearAutoTimer();
    });

    // Queue a single calm walk through all steps (0 -> 1 -> ... -> last) on first scroll entry
    autoPreviewSchedulers.push(() => {
      const scheduleNextStep = () => {
        if (userInteracted || activeIndex >= buttons.length - 1) return;
        autoTimer = window.setTimeout(() => {
          autoTimer = undefined;
          if (userInteracted || activeIndex >= buttons.length - 1) return;
          activateStep(activeIndex + 1, true, false);
          scheduleNextStep();
        }, 1350);
      };

      const trigger = ScrollTrigger.create({
        trigger: root,
        start: "top 68%",
        once: true,
        onEnter: () => {
          if (userInteracted || activeIndex !== 0) return;
          scheduleNextStep();
        },
      });

      return () => {
        clearAutoTimer();
        trigger.kill();
      };
    });
  }

  // Smooth scroll-scrubbed subtle lift on each stage (never hides at opacity: 0)
  const mm = gsap.matchMedia();
  mm.add("(prefers-reduced-motion: no-preference)", () => {
    const tweens = stages.map((stage) =>
      gsap.fromTo(
        stage,
        { y: 26, scale: 0.98 },
        {
          y: 0,
          scale: 1,
          ease: "none",
          scrollTrigger: {
            trigger: stage,
            start: "top 92%",
            end: "top 42%",
            scrub: 0.5,
          },
        },
      ),
    );

    const previewCleanups = autoPreviewSchedulers.map((schedule) => schedule());

    return () => {
      for (const tween of tweens) {
        tween.scrollTrigger?.kill();
        tween.kill();
      }
      for (const cleanup of previewCleanups) cleanup();
      for (const cancel of cancelAutoCallbacks) cancel();
      gsap.set(stages, { clearProps: "transform" });
    };
  });

  scheduleScrollRefresh();
}

initCoreFeatures();
