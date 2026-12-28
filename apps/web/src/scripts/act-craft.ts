// Section 4 (#themes): Minimal floating swatch dock with GSAP Flip pill,
// live-themed writing surface reveal ripple, interactive notebook notes, and
// scroll-scrubbed canvas elevation.
import { themes, type ThemeId } from "@workspace/theme/manifest";
import { applyTheme, getActiveThemeId, THEME_CHANGE_EVENT } from "../lib/theme";
import {
  BASALT_EASE,
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
  scheduleScrollRefresh,
} from "../lib/motion";

interface NotebookNote {
  id: string;
  label: string;
  folder: string;
  title: string;
  prose: string;
  quote: string;
}

function supportsViewTransition(): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as Document & { startViewTransition?: unknown };
  return typeof doc.startViewTransition === "function";
}

function parseNotebookNotes(raw: string | undefined): NotebookNote[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is NotebookNote => {
      if (!item || typeof item !== "object") return false;
      const note = item as Record<string, unknown>;
      return (
        typeof note.id === "string" &&
        typeof note.label === "string" &&
        typeof note.folder === "string" &&
        typeof note.title === "string" &&
        typeof note.prose === "string" &&
        typeof note.quote === "string"
      );
    });
  } catch {
    return [];
  }
}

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
  const sheetTitle = section.querySelector<HTMLElement>("[data-theme-sheet-title]");
  const sheetProse = section.querySelector<HTMLElement>("[data-theme-sheet-prose]");
  const sheetQuote = section.querySelector<HTMLElement>("[data-theme-sheet-quote]");
  const crumbFolder = section.querySelector<HTMLElement>("[data-theme-crumb-folder]");
  const crumbCurrent = section.querySelector<HTMLElement>("[data-theme-crumb-current]");
  const metaEl = section.querySelector<HTMLElement>("[data-theme-meta]");
  const activeNameEl = section.querySelector<HTMLElement>("[data-theme-active-name]");
  const feelEl = section.querySelector<HTMLElement>("[data-theme-feel]");
  const tablist = section.querySelector<HTMLElement>("[data-theme-tabs]");
  const railTabs = Array.from(section.querySelectorAll<HTMLButtonElement>("[data-theme-note]"));
  const notes = parseNotebookNotes(section.dataset.themeNotes);

  let currentId: ThemeId | null = null;
  let activeSwatch: HTMLButtonElement | null = null;
  let pillVisible = false;
  let pendingOrigin: { x: number; y: number } | null = null;
  let currentNoteId: string | null = null;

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

  // --- Interactive notebook rail & live writing sheet ---

  function renderNoteProse(container: HTMLElement, prose: string): void {
    container.textContent = "";
    const pattern = /\[\[([^\]]+)\]\]/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(prose)) !== null) {
      if (match.index > lastIndex) {
        container.append(document.createTextNode(prose.slice(lastIndex, match.index)));
      }

      const label = match[1].trim();
      const target = notes.find((note) => note.label.toLowerCase() === label.toLowerCase());

      if (target) {
        const link = document.createElement("button");
        link.type = "button";
        link.className = "themes-wikilink";
        link.dataset.noteLink = target.id;

        const openBracket = document.createElement("span");
        openBracket.className = "themes-wikilink__bracket";
        openBracket.setAttribute("aria-hidden", "true");
        openBracket.textContent = "[[";
        link.append(openBracket, document.createTextNode(label));

        const closeBracket = document.createElement("span");
        closeBracket.className = "themes-wikilink__bracket";
        closeBracket.setAttribute("aria-hidden", "true");
        closeBracket.textContent = "]]";
        link.append(closeBracket);

        container.append(link);
      } else {
        container.append(document.createTextNode(`[[${label}]]`));
      }

      lastIndex = pattern.lastIndex;
    }

    if (lastIndex < prose.length) {
      container.append(document.createTextNode(prose.slice(lastIndex)));
    }
  }

  function selectNote(noteId: string, options: { animate: boolean; focusTitle?: boolean }): void {
    const note = notes.find((item) => item.id === noteId);
    if (!note) return;

    const changed = currentNoteId !== noteId;
    currentNoteId = noteId;

    railTabs.forEach((tab) => {
      const isActive = tab.dataset.themeNote === noteId;
      tab.classList.toggle("is-active", isActive);
      tab.setAttribute("aria-selected", isActive ? "true" : "false");
      tab.tabIndex = isActive ? 0 : -1;
    });

    if (crumbFolder) crumbFolder.textContent = note.folder;
    if (crumbCurrent) crumbCurrent.textContent = note.label;
    if (sheetTitle) sheetTitle.textContent = note.title;
    if (sheetProse) renderNoteProse(sheetProse, note.prose);
    if (sheetQuote) sheetQuote.textContent = note.quote;

    if (sheetBody) {
      sheetBody.setAttribute("aria-labelledby", `themes-tab-${note.id}`);
      if (changed && options.animate && !prefersReducedMotion()) {
        const items = Array.from(sheetBody.children);
        gsap.killTweensOf(items);
        gsap.fromTo(
          items,
          { y: 8, opacity: 0.35 },
          {
            y: 0,
            opacity: 1,
            duration: 0.32,
            stagger: 0.035,
            ease: BASALT_UI_EASE,
            clearProps: "transform,opacity",
          },
        );
      }
    }

    if (options.focusTitle) {
      sheetTitle?.focus({ preventScroll: true });
    }
  }

  railTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const noteId = tab.dataset.themeNote;
      if (noteId) selectNote(noteId, { animate: true });
    });
  });

  tablist?.addEventListener("keydown", (event) => {
    if (railTabs.length === 0) return;
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>(
      "[data-theme-note]",
    );
    const currentIndex = target ? railTabs.indexOf(target) : -1;
    if (currentIndex < 0) return;

    let nextIndex: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % railTabs.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + railTabs.length) % railTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = railTabs.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = railTabs[nextIndex];
    const nextId = nextTab?.dataset.themeNote;
    if (!nextTab || !nextId) return;
    nextTab.focus();
    selectNote(nextId, { animate: true });
  });

  sheetBody?.addEventListener("click", (event) => {
    const link = (event.target as Element | null)?.closest<HTMLButtonElement>(
      "[data-note-link]",
    );
    if (!link || !sheetBody.contains(link)) return;
    const noteId = link.dataset.noteLink;
    if (!noteId) return;
    selectNote(noteId, { animate: true, focusTitle: true });
  });

  // --- Theme switching, pill glide, and polarity wipe fallback ---

  function runCanvasClipReveal(origin: { x: number; y: number } | null): void {
    if (!canvas || !origin || prefersReducedMotion() || supportsViewTransition()) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = origin.x - rect.left;
    const y = origin.y - rect.top;
    const maxRadius = Math.max(
      Math.hypot(x, y),
      Math.hypot(rect.width - x, y),
      Math.hypot(x, rect.height - y),
      Math.hypot(rect.width - x, rect.height - y),
    );

    gsap.killTweensOf(canvas, "clipPath");
    gsap.fromTo(
      canvas,
      { clipPath: `circle(0px at ${x.toFixed(1)}px ${y.toFixed(1)}px)` },
      {
        clipPath: `circle(${Math.ceil(maxRadius)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
        duration: 0.58,
        ease: BASALT_EASE,
        clearProps: "clipPath",
      },
    );
  }

  function runCanvasRipple(origin: { x: number; y: number } | null): void {
    if (prefersReducedMotion()) return;

    runCanvasClipReveal(origin);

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
        feelEl.textContent = nextActive?.dataset.themeFeelCopy || meta.description || "";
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
  if (canvas) {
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
            invalidateOnRefresh: true,
          },
        },
      );
    });
  }

  if (dock) {
    syncTheme(getActiveThemeId(), { animate: false });
  }

  const initialNoteId =
    railTabs.find((tab) => tab.classList.contains("is-active"))?.dataset.themeNote ??
    notes[0]?.id;
  if (initialNoteId) {
    selectNote(initialNoteId, { animate: false });
  }

  scheduleScrollRefresh();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupThemes, { once: true });
} else {
  setupThemes();
}
