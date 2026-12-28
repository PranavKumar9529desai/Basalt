// Section 3 (#features): Pinned sticky editorial cinema stage with scroll-scrubbed steps.
import {
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
  scheduleScrollRefresh,
  scrollToTarget,
} from "../lib/motion";

interface StepOptions {
  animateImages?: boolean;
  animateThumb?: boolean;
  focus?: boolean;
}

interface StepController {
  setScrubEnabled(enabled: boolean): void;
  applyScrollProgress(progress: number): void;
  reset(): void;
}

function initCoreFeatures(): void {
  const section = document.querySelector<HTMLElement>("#features");
  if (!section) return;

  const corridor = section.querySelector<HTMLElement>("[data-core-corridor]");
  const chaptersWrap = section.querySelector<HTMLElement>("[data-core-chapters]");
  const pinStage = section.querySelector<HTMLElement>("[data-core-pin-stage]");
  if (!corridor || !chaptersWrap || !pinStage) return;

  const chapters = Array.from(
    chaptersWrap.querySelectorAll<HTMLElement>("[data-core-moment]"),
  );
  const stages = Array.from(
    chaptersWrap.querySelectorAll<HTMLElement>("[data-core-stage]"),
  );
  if (chapters.length === 0 || stages.length === 0) return;

  const { gsap, ScrollTrigger, Flip } = ensureGsapPlugins();

  const stageByIndex = new Map<number, HTMLElement>();
  stages.forEach((stage, fallbackIndex) => {
    const parsed = Number(stage.dataset.coreStageIndex);
    const index = Number.isFinite(parsed) ? parsed : fallbackIndex;
    stageByIndex.set(index, stage);
  });

  const createStepController = (stage: HTMLElement): StepController | null => {
    const buttons = Array.from(
      stage.querySelectorAll<HTMLButtonElement>("[data-core-step-btn]"),
    );
    const images = Array.from(
      stage.querySelectorAll<HTMLImageElement>("[data-core-step-img]"),
    );
    const thumb = stage.querySelector<HTMLElement>("[data-core-step-thumb]");
    if (buttons.length < 2 || images.length < 2) return null;

    let activeIndex = 0;
    let scrollBucket = 0;
    let manualHoldBucket: number | null = null;
    let scrubEnabled = false;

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
      const targetBtn = buttons[target];
      if (!thumb || !targetBtn) return;

      const alreadyThere = thumb.parentElement === targetBtn;
      const allowMotion = animate && !prefersReducedMotion();
      gsap.killTweensOf(thumb);

      if (!allowMotion || alreadyThere) {
        if (!alreadyThere) targetBtn.insertBefore(thumb, targetBtn.firstChild);
        gsap.set(thumb, { clearProps: "transform,width" });
        return;
      }

      const state = Flip.getState(thumb);
      targetBtn.insertBefore(thumb, targetBtn.firstChild);
      Flip.from(state, {
        duration: 0.28,
        ease: BASALT_UI_EASE,
        scale: true,
      });
    };

    const activate = (next: number, options: StepOptions = {}) => {
      const target = Math.max(0, Math.min(buttons.length - 1, next));
      const previous = activeIndex;
      const allowMotion = !prefersReducedMotion();
      activeIndex = target;

      buttons.forEach((btn, idx) => {
        const selected = idx === target;
        btn.classList.toggle("is-active", selected);
        btn.setAttribute("aria-selected", selected ? "true" : "false");
        btn.tabIndex = selected ? 0 : -1;
      });

      if (options.focus) buttons[target]?.focus({ preventScroll: true });

      const animateThumb = (options.animateThumb ?? true) && allowMotion;
      moveThumb(target, animateThumb && previous !== target);

      if (previous === target) return;

      if (!(options.animateImages ?? true) || !allowMotion) {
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
        gsap.killTweensOf(fromImg);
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
        duration: 0.22,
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

    const activateFromControl = (next: number, focus: boolean) => {
      if (scrubEnabled) manualHoldBucket = scrollBucket;
      activate(next, { animateImages: true, animateThumb: true, focus });
    };

    buttons.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        activateFromControl(idx, false);
      });

      btn.addEventListener("keydown", (event) => {
        let nextIndex: number | null = null;
        if (event.key === "ArrowRight") nextIndex = (idx + 1) % buttons.length;
        else if (event.key === "ArrowLeft")
          nextIndex = (idx - 1 + buttons.length) % buttons.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = buttons.length - 1;

        if (nextIndex === null) return;
        event.preventDefault();
        activateFromControl(nextIndex, true);
      });
    });

    const applyScrollProgress = (progress: number) => {
      if (!scrubEnabled) return;
      const clamped = Math.max(
        0,
        Math.min(1, Number.isFinite(progress) ? progress : 0),
      );
      const bucket = Math.min(
        buttons.length - 1,
        Math.max(0, Math.floor(clamped * buttons.length)),
      );
      scrollBucket = bucket;

      if (manualHoldBucket !== null) {
        if (bucket === manualHoldBucket) return;
        manualHoldBucket = null;
      }

      if (bucket !== activeIndex) {
        activate(bucket, { animateImages: false, animateThumb: true });
      }
    };

    return {
      setScrubEnabled(enabled) {
        scrubEnabled = enabled;
        if (!enabled) {
          manualHoldBucket = null;
          scrollBucket = 0;
        }
      },
      applyScrollProgress,
      reset() {
        manualHoldBucket = null;
        scrollBucket = 0;
        activeIndex = 0;
        gsap.killTweensOf(images);
        buttons.forEach((btn, idx) => {
          const selected = idx === 0;
          btn.classList.toggle("is-active", selected);
          btn.setAttribute("aria-selected", selected ? "true" : "false");
          btn.tabIndex = selected ? 0 : -1;
        });
        settleImages(0);
        if (thumb) {
          gsap.killTweensOf(thumb);
          const firstBtn = buttons[0];
          if (firstBtn && thumb.parentElement !== firstBtn) {
            firstBtn.insertBefore(thumb, firstBtn.firstChild);
          }
          gsap.set(thumb, { clearProps: "transform,width" });
        }
      },
    };
  };

  const controllers = new Map<number, StepController>();
  chapters.forEach((_, index) => {
    const stage = stageByIndex.get(index);
    if (!stage) return;
    const controller = createStepController(stage);
    if (controller) controllers.set(index, controller);
  });

  // Clicking any editorial chapter scrolls smoothly to its centered reading position.
  corridor.addEventListener("click", (event) => {
    if (!corridor.classList.contains("is-cinema")) return;
    const target = event.target as Element | null;
    if (!target) return;
    if (target.closest("a, button")) return;
    const chapter = target.closest<HTMLElement>("[data-core-moment]");
    if (!chapter || !chaptersWrap.contains(chapter)) return;
    scrollToTarget(chapter);
  });

  const mm = gsap.matchMedia();

  mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
    const ordered: HTMLElement[] = [];
    for (let index = 0; index < chapters.length; index += 1) {
      const stage = stageByIndex.get(index);
      if (!stage) return;
      ordered.push(stage);
    }

    const slots = ordered.map((stage) => stage.parentElement);

    // Zero-duplication docking: move the four stages into the single pinned frame.
    ordered.forEach((stage) => pinStage.appendChild(stage));
    corridor.classList.add("is-cinema");

    let activeChapter = 0;
    let currentStage = 0;

    chapters.forEach((chapter, index) => {
      chapter.classList.toggle("is-active", index === 0);
    });

    ordered.forEach((stage, index) => {
      gsap.killTweensOf(stage);
      gsap.set(stage, { clearProps: "clipPath,transform,zIndex" });
      stage.classList.toggle("is-current", index === 0);
      stage.classList.remove("is-leaving");
      stage.setAttribute("aria-hidden", index === 0 ? "false" : "true");
    });

    controllers.forEach((controller) => controller.setScrubEnabled(true));

    const transitionStage = (nextIndex: number, direction: number) => {
      if (nextIndex === currentStage) return;
      const nextStage = ordered[nextIndex];
      const prevStage = ordered[currentStage];
      if (!nextStage || !prevStage) return;

      ordered.forEach((stage, index) => {
        if (index === nextIndex || index === currentStage) return;
        gsap.killTweensOf(stage);
        gsap.set(stage, { clearProps: "clipPath,transform,zIndex" });
        stage.classList.remove("is-current", "is-leaving");
        stage.setAttribute("aria-hidden", "true");
      });

      gsap.killTweensOf(prevStage);
      gsap.killTweensOf(nextStage);
      gsap.set(prevStage, { clearProps: "clipPath,transform,zIndex" });
      gsap.set(nextStage, { clearProps: "clipPath,transform,zIndex" });

      prevStage.classList.remove("is-current");
      prevStage.classList.add("is-leaving");
      prevStage.setAttribute("aria-hidden", "true");
      gsap.set(prevStage, { zIndex: 1 });

      nextStage.classList.remove("is-leaving");
      nextStage.classList.add("is-current");
      nextStage.setAttribute("aria-hidden", "false");
      gsap.set(nextStage, { zIndex: 2 });

      currentStage = nextIndex;

      const fromClip =
        direction >= 0 ? "inset(100% 0% 0% 0%)" : "inset(0% 0% 100% 0%)";

      gsap.fromTo(
        nextStage,
        { clipPath: fromClip, scale: 1.015 },
        {
          clipPath: "inset(0% 0% 0% 0%)",
          scale: 1,
          duration: 0.58,
          ease: BASALT_UI_EASE,
          onComplete: () => {
            prevStage.classList.remove("is-leaving");
            gsap.set(nextStage, { clearProps: "clipPath,transform,zIndex" });
            gsap.set(prevStage, { clearProps: "clipPath,transform,zIndex" });
          },
        },
      );
    };

    const setActiveChapter = (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(chapters.length - 1, nextIndex));
      if (clamped === activeChapter) return;
      const previous = activeChapter;
      activeChapter = clamped;
      chapters.forEach((chapter, index) => {
        chapter.classList.toggle("is-active", index === clamped);
      });
      transitionStage(clamped, clamped > previous ? 1 : -1);
    };

    const triggers: ReturnType<typeof ScrollTrigger.create>[] = [];

    // One pinned cinema frame centered in the viewport for the entire corridor.
    // pin spacer height = frame + (chapters - frame) = chapters height, so layout stays exact.
    triggers.push(
      ScrollTrigger.create({
        trigger: pinStage,
        start: "center center",
        end: () =>
          `+=${Math.max(0, chaptersWrap.offsetHeight - pinStage.offsetHeight)}`,
        pin: true,
        pinSpacing: true,
        anticipatePin: 1,
        invalidateOnRefresh: true,
      }),
    );

    chapters.forEach((chapter, index) => {
      const controller = controllers.get(index);

      triggers.push(
        ScrollTrigger.create({
          trigger: chapter,
          start: "top 42%",
          end: "bottom 42%",
          invalidateOnRefresh: true,
          onToggle: (self) => {
            if (self.isActive) setActiveChapter(index);
          },
          onRefresh: (self) => {
            if (self.isActive) setActiveChapter(index);
          },
        }),
      );

      if (controller) {
        const scrubTrigger = ScrollTrigger.create({
          trigger: chapter,
          start: "top 42%",
          end: "bottom 42%",
          invalidateOnRefresh: true,
          onUpdate: (self) => controller.applyScrollProgress(self.progress),
          onRefresh: (self) => controller.applyScrollProgress(self.progress),
        });
        triggers.push(scrubTrigger);
        controller.applyScrollProgress(scrubTrigger.progress);
      }
    });

    scheduleScrollRefresh();

    return () => {
      for (const trigger of triggers) trigger.kill(true);
      controllers.forEach((controller) => {
        controller.setScrubEnabled(false);
        controller.reset();
      });
      ordered.forEach((stage, index) => {
        gsap.killTweensOf(stage);
        gsap.set(stage, { clearProps: "clipPath,transform,zIndex" });
        stage.classList.remove("is-current", "is-leaving");
        stage.removeAttribute("aria-hidden");
        const slot = slots[index];
        if (slot) slot.appendChild(stage);
      });
      chapters.forEach((chapter) => chapter.classList.remove("is-active"));
      corridor.classList.remove("is-cinema");
      activeChapter = 0;
      currentStage = 0;
      scheduleScrollRefresh();
    };
  });

  scheduleScrollRefresh();
}

initCoreFeatures();
