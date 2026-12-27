// Section 4 (#themes): Minimal floating swatch dock with GSAP Flip pill,
// live-themed writing surface reveal ripple, and scroll-scrubbed elevation.
import { themes, type ThemeId } from "@workspace/theme/manifest";
import { applyTheme, getActiveThemeId, THEME_CHANGE_EVENT } from "../lib/theme";
import {
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
  scheduleScrollRefresh,
} from "../lib/motion";

const THEME_FEEL: Partial<Record<ThemeId, string>> = {
  dark: "Cool obsidian neutrals",
  amoled: "True OLED black & violet",
  graphite: "Monochrome focus dark",
  espresso: "Warm walnut & soft amber",
  slate: "Nordic blue-slate & cyan",
  light: "Crisp gallery-white sheet",
  paper: "Warm archival book paper",
  stone: "Low-glare stone & sage",
};

function setupThemes(): void {
  const { gsap, Flip } = ensureGsapPlugins();
  const section = document.querySelector<HTMLElement>("#themes");
  if (!section) return;

  const dock = section.querySelector<HTMLElement>("[data-theme-dock]");
  const pill = section.querySelector<HTMLElement>("[data-theme-pill]");
  const swatches = Array.from(section.querySelectorAll<HTMLButtonElement>("[data-live-theme]"));
  const canvas = section.querySelector<HTMLElement>("[data-theme-canvas]");
  const ripple = section.querySelector<HTMLElement>("[data-theme-ripple]");
  const sheetBody = section.querySelector<HTMLElement>("[data-theme-sheet-body]");
  const metaEl = section.querySelector<HTMLElement>("[data-theme-meta]");
  const activeNameEl = section.querySelector<HTMLElement>("[data-theme-active-name]");
  const feelEl = section.querySelector<HTMLElement>("[data-theme-feel]");

  let currentId: ThemeId | null = null;
  let activeSwatch: HTMLButtonElement | null = null;
  let pillVisible = false;
  let pendingOrigin: { x: number; y: number } | null = null;

  function positionPill(target: HTMLButtonElement | null, animate: boolean): void {
    if (!pill || !dock) return;
    const reduced = prefersReducedMotion();
    gsap.killTweensOf(pill);

    if (!target) {
      pillVisible = false;
      if (animate && !reduced) {
        gsap.to(pill, { opacity: 0, duration: 0.2, ease: BASALT_UI_EASE });
      } else {
        gsap.set(pill, { opacity: 0 });
      }
      return;
    }

    if (!animate || reduced || !pillVisible) {
      Flip.fit(pill, target, { scale: false, duration: 0 });
      if (animate && !reduced && !pillVisible) {
        gsap.fromTo(pill, { opacity: 0 }, { opacity: 1, duration: 0.24, ease: BASALT_UI_EASE });
      } else {
        gsap.set(pill, { opacity: 1 });
      }
      pillVisible = true;
      return;
    }

    gsap.set(pill, { opacity: 1 });
    Flip.fit(pill, target, {
      scale: false,
      duration: 0.36,
      ease: BASALT_UI_EASE,
    });
    pillVisible = true;
  }

  function runCanvasRipple(origin: { x: number; y: number } | null): void {
    if (prefersReducedMotion()) return;

    if (ripple && canvas) {
      const rect = canvas.getBoundingClientRect();
      let relX = 50;
      let relY = 0;
      if (origin && rect.width > 0 && rect.height > 0) {
        relX = Math.max(0, Math.min(100, ((origin.x - rect.left) / rect.width) * 100));
        relY = Math.max(0, Math.min(100, ((origin.y - rect.top) / rect.height) * 100));
      }
      ripple.style.setProperty("--ripple-x", `${relX.toFixed(1)}%`);
      ripple.style.setProperty("--ripple-y", `${relY.toFixed(1)}%`);

      gsap.killTweensOf(ripple);
      gsap.fromTo(
        ripple,
        { opacity: 0.9, scale: 0.18 },
        {
          opacity: 0,
          scale: 1.85,
          duration: 0.62,
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    }

    if (sheetBody) {
      const items = Array.from(sheetBody.children);
      gsap.killTweensOf(items);
      gsap.fromTo(
        items,
        { y: 7, opacity: 0.62 },
        {
          y: 0,
          opacity: 1,
          duration: 0.4,
          stagger: 0.038,
          ease: BASALT_UI_EASE,
          clearProps: "transform,opacity",
        },
      );
    }
  }

  function syncTheme(
    themeId: ThemeId,
    options: { animate: boolean; origin?: { x: number; y: number } | null },
  ): void {
    if (options.animate && themeId === currentId) return;
    currentId = themeId;

    let nextActive: HTMLButtonElement | null = null;
    for (const swatch of swatches) {
      const active = swatch.dataset.liveTheme === themeId;
      swatch.classList.toggle("is-active", active);
      swatch.setAttribute("aria-pressed", active ? "true" : "false");
      if (active) nextActive = swatch;
    }

    activeSwatch = nextActive;
    positionPill(nextActive, options.animate);

    const meta = themes.find((item) => item.id === themeId) ?? themes[0];
    if (meta) {
      const modeLabel = meta.mode === "dark" ? "Dark" : "Light";
      if (metaEl) metaEl.textContent = `${meta.label} · ${modeLabel}`;
      if (activeNameEl) activeNameEl.textContent = meta.label;
      if (feelEl) {
        const feelCopy =
          nextActive?.dataset.themeFeelCopy || THEME_FEEL[meta.id] || meta.description || "";
        feelEl.textContent = feelCopy;
      }
    }

    if (options.animate) {
      runCanvasRipple(options.origin ?? null);
    }
  }

  swatches.forEach((swatch) => {
    swatch.addEventListener("click", () => {
      const id = swatch.dataset.liveTheme;
      const theme = themes.find((item) => item.id === id);
      if (!theme) return;

      const rect = swatch.getBoundingClientRect();
      const origin = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
      pendingOrigin = origin;
      applyTheme(theme.id, { animate: true, origin });
    });
  });

  window.addEventListener(THEME_CHANGE_EVENT, (event) => {
    const detail = (event as CustomEvent<{ id?: ThemeId }>).detail;
    const nextId = detail?.id ?? getActiveThemeId();
    const origin = pendingOrigin;
    pendingOrigin = null;
    syncTheme(nextId, { animate: true, origin });
  });

  // Keep the Flip pill locked onto the active button across viewport/font changes.
  if (dock && typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => {
      if (activeSwatch) positionPill(activeSwatch, false);
    });
    observer.observe(dock);
  }
  document.fonts?.ready
    ?.then(() => {
      if (activeSwatch) positionPill(activeSwatch, false);
    })
    .catch(() => {});

  // Scroll-scrubbed gentle elevation of the writing canvas (no opacity: 0 trap).
  if (canvas && !prefersReducedMotion()) {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(
        canvas,
        { y: 34, scale: 0.96 },
        {
          y: 0,
          scale: 1,
          ease: "none",
          scrollTrigger: {
            trigger: canvas,
            start: "top 94%",
            end: "top 40%",
            scrub: 0.5,
          },
        },
      );
    });
  }

  if (dock) {
    syncTheme(getActiveThemeId(), { animate: false });
  }

  scheduleScrollRefresh();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupThemes, { once: true });
} else {
  setupThemes();
}
