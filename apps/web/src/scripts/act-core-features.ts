// Section 3 (#features): Scroll-scrubbed asymmetric showcase & quiet click-to-inspect lightbox.
import {
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
  scheduleScrollRefresh,
} from "../lib/motion";

function initCoreFeatures(): void {
  const section = document.querySelector<HTMLElement>("#features");
  if (!section) return;

  const items = Array.from(section.querySelectorAll<HTMLElement>("[data-core-item]"));
  const triggers = Array.from(section.querySelectorAll<HTMLButtonElement>("[data-core-zoom]"));
  const lightbox = section.querySelector<HTMLElement>("[data-core-lightbox]");
  const backdrop = lightbox?.querySelector<HTMLElement>("[data-core-lightbox-backdrop]") ?? null;
  const dialog = lightbox?.querySelector<HTMLElement>("[data-core-lightbox-dialog]") ?? null;
  const imgEl = lightbox?.querySelector<HTMLImageElement>("[data-core-lightbox-img]") ?? null;
  const kickerEl = lightbox?.querySelector<HTMLElement>("[data-core-lightbox-kicker]") ?? null;
  const titleEl = lightbox?.querySelector<HTMLElement>("[data-core-lightbox-title]") ?? null;
  const descEl = lightbox?.querySelector<HTMLElement>("[data-core-lightbox-desc]") ?? null;
  const docsEl = lightbox?.querySelector<HTMLAnchorElement>("[data-core-lightbox-docs]") ?? null;
  const closeBtn = lightbox?.querySelector<HTMLButtonElement>("[data-core-lightbox-close]") ?? null;

  const { gsap } = ensureGsapPlugins();

  let activeTrigger: HTMLButtonElement | null = null;
  let isClosing = false;

  const setLightboxScrollLock = (locked: boolean) => {
    document.body.style.overflow = locked ? "hidden" : "";
  };

  const finishClose = () => {
    if (!lightbox) return;
    lightbox.hidden = true;
    isClosing = false;
    setLightboxScrollLock(false);
    if (imgEl) {
      imgEl.removeAttribute("src");
      imgEl.alt = "";
    }
    if (backdrop) gsap.set(backdrop, { clearProps: "opacity" });
    if (dialog) gsap.set(dialog, { clearProps: "opacity,transform" });
    activeTrigger?.focus({ preventScroll: true });
    activeTrigger = null;
  };

  const closeLightbox = () => {
    if (!lightbox || lightbox.hidden || isClosing) return;

    if (backdrop) gsap.killTweensOf(backdrop);
    if (dialog) gsap.killTweensOf(dialog);

    if (prefersReducedMotion() || !dialog || !backdrop) {
      finishClose();
      return;
    }

    isClosing = true;
    gsap.to(backdrop, {
      opacity: 0,
      duration: 0.18,
      ease: "power2.in",
    });
    gsap.to(dialog, {
      opacity: 0,
      y: 6,
      scale: 0.975,
      duration: 0.18,
      ease: "power2.in",
      onComplete: finishClose,
    });
  };

  const openLightbox = (trigger: HTMLButtonElement) => {
    if (!lightbox || !imgEl || !dialog || !backdrop) return;

    const src = trigger.dataset.coreSrc ?? "";
    if (!src) return;

    gsap.killTweensOf(backdrop);
    gsap.killTweensOf(dialog);
    isClosing = false;
    activeTrigger = trigger;

    imgEl.src = src;
    imgEl.alt = trigger.dataset.coreAlt ?? "";
    if (kickerEl) kickerEl.textContent = trigger.dataset.coreKicker ?? "";
    if (titleEl) titleEl.textContent = trigger.dataset.coreTitle ?? "";
    if (descEl) descEl.textContent = trigger.dataset.coreDesc ?? "";

    const docsUrl = trigger.dataset.coreDocs ?? "";
    if (docsEl) {
      if (docsUrl) {
        docsEl.href = docsUrl;
        docsEl.hidden = false;
      } else {
        docsEl.hidden = true;
      }
    }

    lightbox.hidden = false;
    setLightboxScrollLock(true);
    closeBtn?.focus({ preventScroll: true });

    if (prefersReducedMotion()) {
      gsap.set(backdrop, { clearProps: "opacity" });
      gsap.set(dialog, { clearProps: "opacity,transform" });
      return;
    }

    gsap.fromTo(
      backdrop,
      { opacity: 0 },
      { opacity: 1, duration: 0.24, ease: BASALT_UI_EASE, clearProps: "opacity" },
    );
    gsap.fromTo(
      dialog,
      { opacity: 0, y: 12, scale: 0.96 },
      {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 0.24,
        ease: BASALT_UI_EASE,
        clearProps: "opacity,transform",
      },
    );
  };

  if (lightbox) {
    for (const trigger of triggers) {
      trigger.addEventListener("click", () => openLightbox(trigger));
    }

    backdrop?.addEventListener("click", closeLightbox);
    closeBtn?.addEventListener("click", closeLightbox);

    window.addEventListener(
      "keydown",
      (event) => {
        if (lightbox.hidden) return;

        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeLightbox();
          return;
        }

        if (event.key === "Tab") {
          const focusables: HTMLElement[] = [];
          if (docsEl && !docsEl.hidden) focusables.push(docsEl);
          if (closeBtn) focusables.push(closeBtn);
          if (focusables.length === 0) return;

          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement;

          if (event.shiftKey) {
            if (active === first || !lightbox.contains(active)) {
              event.preventDefault();
              last.focus();
            }
          } else if (active === last || !lightbox.contains(active)) {
            event.preventDefault();
            first.focus();
          }
        }
      },
      true,
    );
  }

  // Smooth scroll-scrubbed entrance for each showcase block (no opacity: 0 trap)
  if (items.length > 0) {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const tweens = items.map((item) =>
        gsap.fromTo(
          item,
          { y: 30, scale: 0.975 },
          {
            y: 0,
            scale: 1,
            ease: "none",
            scrollTrigger: {
              trigger: item,
              start: "top 94%",
              end: "top 44%",
              scrub: 0.5,
            },
          },
        ),
      );

      return () => {
        for (const tween of tweens) {
          tween.scrollTrigger?.kill();
          tween.kill();
        }
        gsap.set(items, { clearProps: "transform" });
      };
    });
  }

  scheduleScrollRefresh();
}

initCoreFeatures();
