// Act IV: WASM WIT capability inspection + live theme switcher & archived matrix.
import { themes, type ThemeId } from "@workspace/theme/manifest";
import { WIT_CAPABILITIES } from "../data/acts";
import { applyTheme, getActiveThemeId, THEME_CHANGE_EVENT } from "../lib/theme";
import { BASALT_EASE, ensureGsapPlugins, prefersReducedMotion } from "../lib/motion";

interface MatrixItem {
  id: string;
  src: string;
  label: string;
  mode: string;
}

function setupCapabilities(): void {
  const pills = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-wit-pill]"));
  const inspector = document.querySelector<HTMLElement>("[data-wit-inspector]");
  if (pills.length === 0 || !inspector) return;
  const inspectorEl: HTMLElement = inspector;

  const status = inspector.querySelector<HTMLElement>("[data-wit-status]");
  const iface = inspector.querySelector<HTMLElement>("[data-wit-interface]");
  const fnList = inspector.querySelector<HTMLElement>("[data-wit-functions]");
  const enforcement = inspector.querySelector<HTMLElement>("[data-wit-enforcement]");

  function selectCapability(id: string, options: { roving: boolean; focus?: boolean }): void {
    const capability = WIT_CAPABILITIES.find((item) => item.id === id);
    if (!capability) return;

    let nextPill: HTMLButtonElement | null = null;
    for (const pill of pills) {
      const active = pill.dataset.witPill === id;
      pill.classList.toggle("is-active", active);
      pill.setAttribute("aria-pressed", active ? "true" : "false");
      if (options.roving) {
        pill.tabIndex = active ? 0 : -1;
      }
      if (active) nextPill = pill;
    }

    const granted = capability.grantedByClipper;
    inspectorEl.dataset.witState = granted ? "granted" : "denied";

    if (status) {
      status.textContent = granted ? "GRANTED · Host-enforced" : "FAILS CLOSED · Undeclared";
      status.classList.toggle("is-granted", granted);
      status.classList.toggle("is-denied", !granted);
    }

    if (iface) {
      iface.textContent = capability.witInterface;
    }

    if (fnList) {
      fnList.replaceChildren(
        ...capability.functions.map((fn) => {
          const item = document.createElement("li");
          item.className = "craft-inspector__fn";
          item.textContent = fn;
          return item;
        }),
      );
    }

    if (enforcement) {
      enforcement.textContent = capability.enforcement;
    }

    if (options.focus && nextPill) {
      nextPill.focus();
    }
  }

  pills.forEach((pill, index) => {
    const id = pill.dataset.witPill ?? "";

    pill.addEventListener("click", () => {
      selectCapability(id, { roving: true });
    });

    pill.addEventListener("pointerenter", () => {
      selectCapability(id, { roving: false });
    });

    pill.addEventListener("focus", () => {
      selectCapability(id, { roving: true });
    });

    pill.addEventListener("keydown", (event) => {
      let delta = 0;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") delta = 1;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") delta = -1;
      if (delta === 0) return;

      event.preventDefault();
      const nextIndex = (index + delta + pills.length) % pills.length;
      const nextPill = pills[nextIndex];
      const nextId = nextPill?.dataset.witPill;
      if (nextId) {
        selectCapability(nextId, { roving: true, focus: true });
      }
    });
  });

  const initialId = pills[0]?.dataset.witPill;
  if (initialId) {
    selectCapability(initialId, { roving: true });
  }
}

function setupThemeEngine(): void {
  const themeSection = document.querySelector<HTMLElement>(".act-craft--themes");
  if (!themeSection) return;

  const swatches = Array.from(
    themeSection.querySelectorAll<HTMLButtonElement>("[data-live-theme]"),
  );
  const labelEl = themeSection.querySelector<HTMLElement>("[data-theme-label]");
  const modeEl = themeSection.querySelector<HTMLElement>("[data-theme-mode]");
  const descEl = themeSection.querySelector<HTMLElement>("[data-theme-desc]");
  const seedEl = themeSection.querySelector<HTMLElement>("[data-theme-seed]");

  function syncTheme(themeId: ThemeId): void {
    for (const swatch of swatches) {
      const active = swatch.dataset.liveTheme === themeId;
      swatch.classList.toggle("is-active", active);
      swatch.setAttribute("aria-pressed", active ? "true" : "false");
    }

    const meta = themes.find((item) => item.id === themeId) ?? themes[0];
    if (!meta) return;

    if (labelEl) labelEl.textContent = meta.label;
    if (modeEl) {
      modeEl.textContent = meta.mode;
      modeEl.dataset.mode = meta.mode;
    }
    if (descEl) descEl.textContent = meta.description ?? "";
    if (seedEl) {
      const seed = meta.seed;
      seedEl.textContent = seed
        ? `H: ${Math.round(seed.hue)}° · C: ${seed.chroma.toFixed(3)}`
        : "Seed not published";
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
      applyTheme(theme.id, { animate: true, origin });
      syncTheme(theme.id);
    });
  });

  window.addEventListener(THEME_CHANGE_EVENT, () => {
    syncTheme(getActiveThemeId());
  });

  syncTheme(getActiveThemeId());
}

function setupThemeMatrix(gsap: ReturnType<typeof ensureGsapPlugins>["gsap"]): void {
  const matrixRoot = document.querySelector<HTMLElement>(".theme-matrix");
  if (!matrixRoot) return;

  const picks = Array.from(matrixRoot.querySelectorAll<HTMLButtonElement>("[data-matrix-pick]"));
  const thumbs = Array.from(matrixRoot.querySelectorAll<HTMLButtonElement>("[data-matrix-thumb]"));
  const toggle = matrixRoot.querySelector<HTMLButtonElement>("[data-matrix-toggle]");
  const grid = matrixRoot.querySelector<HTMLElement>("[data-matrix-grid]");
  const stage = matrixRoot.querySelector<HTMLElement>("[data-matrix-stage]");
  const image = matrixRoot.querySelector<HTMLImageElement>("[data-matrix-image]");
  const caption = matrixRoot.querySelector<HTMLElement>("[data-matrix-caption]");

  if (!image) return;
  const imageEl: HTMLImageElement = image;

  let currentId =
    stage?.dataset.matrixActive ??
    imageEl.dataset.matrixId ??
    picks[0]?.dataset.matrixPick ??
    "";

  function readItem(button: HTMLButtonElement): MatrixItem {
    const id = button.dataset.matrixPick ?? button.dataset.matrixThumb ?? "";
    return {
      id,
      src: button.dataset.matrixSrc ?? "",
      label: button.dataset.matrixLabel ?? id,
      mode: button.dataset.matrixMode ?? "",
    };
  }

  function syncActiveStates(id: string): void {
    for (const pick of picks) {
      const active = pick.dataset.matrixPick === id;
      pick.classList.toggle("is-active", active);
      pick.setAttribute("aria-pressed", active ? "true" : "false");
    }
    for (const thumb of thumbs) {
      const active = thumb.dataset.matrixThumb === id;
      thumb.classList.toggle("is-active", active);
      thumb.setAttribute("aria-pressed", active ? "true" : "false");
    }
    if (stage) stage.dataset.matrixActive = id;
    imageEl.dataset.matrixId = id;
  }

  function applyMatrixImage(src: string, animate: boolean): void {
    const reduced = prefersReducedMotion();
    const finalize = (): void => {
      gsap.killTweensOf(imageEl);
      if (!animate || reduced) {
        gsap.set(imageEl, { clearProps: "clipPath" });
        imageEl.src = src;
        return;
      }
      imageEl.src = src;
      gsap.fromTo(
        imageEl,
        { clipPath: "circle(0% at 50% 50%)" },
        {
          clipPath: "circle(150% at 50% 50%)",
          duration: 0.72,
          ease: BASALT_EASE,
          clearProps: "clipPath",
        },
      );
    };

    if (!animate || reduced) {
      finalize();
      return;
    }

    let applied = false;
    const preload = new Image();
    const done = (): void => {
      if (applied) return;
      applied = true;
      preload.onload = null;
      preload.onerror = null;
      finalize();
    };
    preload.onload = done;
    preload.onerror = done;
    preload.src = src;
    if (preload.complete) done();
  }

  function selectMatrix(button: HTMLButtonElement, animate: boolean): void {
    const item = readItem(button);
    const changed = item.id !== currentId;
    currentId = item.id;
    syncActiveStates(item.id);

    if (caption) {
      caption.textContent = `${item.label} · ${item.mode} · archived capture`;
    }
    imageEl.alt = `${item.label} workspace theme capture`;

    if (!changed || !item.src) return;
    applyMatrixImage(item.src, animate);
  }

  picks.forEach((pick) => {
    pick.addEventListener("click", () => {
      selectMatrix(pick, true);
    });
  });

  thumbs.forEach((thumb) => {
    thumb.addEventListener("click", () => {
      selectMatrix(thumb, true);
    });
  });

  if (toggle && grid) {
    toggle.addEventListener("click", () => {
      const expanded = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!expanded));
      grid.hidden = expanded;
    });
  }

  if (currentId) syncActiveStates(currentId);
}

function setupReveal(gsap: ReturnType<typeof ensureGsapPlugins>["gsap"]): void {
  const elements = Array.from(document.querySelectorAll<HTMLElement>("[data-craft-reveal]"));
  if (elements.length === 0 || prefersReducedMotion()) return;

  const mm = gsap.matchMedia();
  mm.add("(prefers-reduced-motion: no-preference)", () => {
    elements.forEach((element) => {
      gsap.from(element, {
        opacity: 0,
        y: 26,
        duration: 0.85,
        ease: BASALT_EASE,
        clearProps: "opacity,transform",
        scrollTrigger: {
          trigger: element,
          start: "top 86%",
          once: true,
        },
      });
    });
  });
}

function init(): void {
  const { gsap } = ensureGsapPlugins();
  setupCapabilities();
  setupThemeEngine();
  setupThemeMatrix(gsap);
  setupReveal(gsap);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
