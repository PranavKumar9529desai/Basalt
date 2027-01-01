import { themes, type ThemeId } from "@workspace/theme/manifest";
import { SITE } from "../data/site";
import {
  ensureGsapPlugins,
  scheduleScrollRefresh,
  scrollToTarget,
} from "../lib/motion";
import { applyTheme, getActiveThemeId, THEME_CHANGE_EVENT } from "../lib/theme";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  meta: string;
  keywords: string;
  run: () => void;
}

function resolveAnchorTarget(hash: string): HTMLElement | null {
  if (!hash.startsWith("#") || hash.length < 2) return null;
  const raw = hash.slice(1);
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    id = raw;
  }
  return document.getElementById(id);
}

function navigateToAnchor(hash: string): void {
  const target = resolveAnchorTarget(hash);
  if (!target) return;
  scrollToTarget(target, true);
  if (window.location.hash !== hash) {
    window.history.replaceState(null, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
}

function jumpTo(hash: string, close: () => void): void {
  close();
  navigateToAnchor(hash);
}

function buildCommands(close: () => void, setStatus: (msg: string) => void): CommandItem[] {
  const navCommands: CommandItem[] = [
    {
      id: "jump-top",
      group: "Navigate",
      label: "Top",
      meta: "#top",
      keywords: "hero top home intro",
      run: () => jumpTo("#top", close),
    },
    {
      id: "jump-workspace",
      group: "Navigate",
      label: "Everything Built In — Excalidraw, Dataview, Tasks, Kanban, Calendar, Bases",
      meta: "#workspace",
      keywords: "workspace drawing excalidraw dataview dql tasks kanban calendar bases x-ray",
      run: () => jumpTo("#workspace", close),
    },
    {
      id: "jump-features",
      group: "Navigate",
      label: "Core Features — Tables, Math, Mermaid, Insert Menu, Search, Graph",
      meta: "#features",
      keywords: "features editor tables math mermaid image embed slash insert menu search graph",
      run: () => jumpTo("#features", close),
    },
    {
      id: "jump-speed",
      group: "Navigate",
      label: "Built for 25,000 Notes",
      meta: "#speed",
      keywords: "speed fast rust 25000 performance local plain files",
      run: () => jumpTo("#speed", close),
    },
    {
      id: "jump-themes",
      group: "Navigate",
      label: "Themes",
      meta: "#themes",
      keywords: "themes dark light palette basalt alabaster paper",
      run: () => jumpTo("#themes", close),
    },
    {
      id: "jump-download",
      group: "Navigate",
      label: "Download Basalt",
      meta: "#download",
      keywords: "download install linux macos windows source release",
      run: () => jumpTo("#download", close),
    },
  ];

  const actionCommands: CommandItem[] = [
    {
      id: "copy-install",
      group: "Actions",
      label: "Copy source install command",
      meta: SITE.installCommand,
      keywords: "copy bun run install local source build",
      run: () => {
        navigator.clipboard?.writeText(SITE.installCommand).catch(() => {});
        setStatus(`Copied: ${SITE.installCommand}`);
        window.setTimeout(close, 500);
      },
    },
    {
      id: "open-docs",
      group: "Actions",
      label: "Open Documentation",
      meta: "Docs",
      keywords: "docs guide reference intro",
      run: () => {
        close();
        window.open(SITE.docsUrl, "_blank", "noopener,noreferrer");
      },
    },
    {
      id: "open-github",
      group: "Actions",
      label: "Open GitHub Repository",
      meta: "github.com",
      keywords: "github repo source code issues",
      run: () => {
        close();
        window.open(SITE.githubUrl, "_blank", "noopener,noreferrer");
      },
    },
    {
      id: "open-releases",
      group: "Actions",
      label: `Download latest release (${SITE.version})`,
      meta: "GitHub Releases",
      keywords: "download release binary appimage dmg exe",
      run: () => {
        close();
        window.open(SITE.releasesUrl, "_blank", "noopener,noreferrer");
      },
    },
  ];

  const themeCommands: CommandItem[] = themes.map((t) => ({
    id: `theme-${t.id}`,
    group: "Switch Theme",
    label: t.label,
    meta: t.mode,
    keywords: `theme color palette ${t.id} ${t.label} ${t.mode}`,
    run: () => {
      applyTheme(t.id as ThemeId, {
        animate: true,
        origin: { x: window.innerWidth / 2, y: window.innerHeight * 0.25 },
      });
      setStatus(`Theme: ${t.label}`);
      close();
    },
  }));

  return [...navCommands, ...actionCommands, ...themeCommands];
}

function initSmoothScroll(): void {
  const { gsap, ScrollSmoother } = ensureGsapPlugins();
  const mm = gsap.matchMedia();

  mm.add(
    "(prefers-reduced-motion: no-preference) and (min-width: 1024px)",
    () => {
      const wrapper = document.querySelector<HTMLElement>("#smooth-wrapper");
      const content = document.querySelector<HTMLElement>("#smooth-content");
      if (!wrapper || !content) return;

      // CSS smooth scrolling fights ScrollSmoother's own translation loop.
      const root = document.documentElement;
      const previousScrollBehavior = root.style.scrollBehavior;
      root.style.scrollBehavior = "auto";

      const smoother = ScrollSmoother.create({
        wrapper: "#smooth-wrapper",
        content: "#smooth-content",
        smooth: 0.78,
        smoothTouch: 0,
        effects: false,
        normalizeScroll: false,
      });

      scheduleScrollRefresh();

      return () => {
        smoother.kill();
        root.style.scrollBehavior = previousScrollBehavior;
        scheduleScrollRefresh();
      };
    },
  );
}

function initNavScrollState(): void {
  const nav = document.querySelector<HTMLElement>("[data-web-nav]");
  if (!nav) return;

  const { ScrollTrigger, ScrollSmoother } = ensureGsapPlugins();

  const setScrolled = (scrolled: boolean) => {
    nav.dataset.scrolled = scrolled ? "true" : "false";
  };

  const sync = () => {
    const y = Math.max(window.scrollY, ScrollSmoother.get()?.scrollTop() ?? 0);
    setScrolled(y > 18);
  };

  sync();

  ScrollTrigger.create({
    start: 20,
    end: "max",
    onEnter: () => setScrolled(true),
    onLeaveBack: () => setScrolled(false),
    onUpdate: sync,
    onRefresh: sync,
  });
}

function initAnchorNavigation(): void {
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const origin = event.target;
    if (!(origin instanceof Element)) return;
    const anchor = origin.closest<HTMLAnchorElement>('a[href^="#"]');
    if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    const href = anchor.getAttribute("href");
    if (!href) return;
    const target = resolveAnchorTarget(href);
    if (!target) return;
    event.preventDefault();
    navigateToAnchor(href);
  });
}

function initInitialHash(): void {
  const hash = window.location.hash;
  if (!hash || hash.length < 2) return;
  const target = resolveAnchorTarget(hash);
  if (!target) return;

  const { ScrollTrigger } = ensureGsapPlugins();
  let userScrolled = false;
  const markScrolled = () => {
    userScrolled = true;
  };

  window.addEventListener("wheel", markScrolled, { passive: true, once: true });
  window.addEventListener("touchstart", markScrolled, { passive: true, once: true });
  window.addEventListener("keydown", markScrolled, { once: true });

  const jump = () => {
    if (userScrolled) return;
    ScrollTrigger.refresh();
    scrollToTarget(target, false);
    scheduleScrollRefresh();
  };

  window.requestAnimationFrame(jump);
  if (document.readyState !== "complete") {
    window.addEventListener(
      "load",
      () => {
        window.requestAnimationFrame(jump);
      },
      { once: true },
    );
  }
}

export function initChrome(): void {
  initSmoothScroll();
  initNavScrollState();
  initAnchorNavigation();
  initInitialHash();

  const root = document.querySelector<HTMLElement>("[data-cmdk]");
  const input = root?.querySelector<HTMLInputElement>("[data-cmdk-input]");
  const resultsEl = root?.querySelector<HTMLElement>("[data-cmdk-results]");
  const statusEl = root?.querySelector<HTMLElement>("[data-cmdk-status]");
  if (!root || !input || !resultsEl || !statusEl) return;

  let activeIndex = 0;
  let filtered: CommandItem[] = [];
  let opener: HTMLElement | null = null;

  const setStatus = (msg: string) => {
    statusEl.textContent = msg;
  };

  const syncThemeStatus = () => {
    const active = themes.find((t) => t.id === getActiveThemeId());
    setStatus(active ? `Theme: ${active.label}` : "Basalt");
  };

  const close = () => {
    root.hidden = true;
    document.body.style.overflow = "";
    opener?.focus();
    opener = null;
  };

  const commands = buildCommands(close, setStatus);

  const render = () => {
    const q = input.value.trim().toLowerCase();
    filtered = q
      ? commands.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            item.group.toLowerCase().includes(q) ||
            item.meta.toLowerCase().includes(q) ||
            item.keywords.toLowerCase().includes(q),
        )
      : commands;
    if (activeIndex >= filtered.length) activeIndex = 0;

    resultsEl.textContent = "";
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "web-cmdk__empty";
      empty.textContent = `No commands matching "${input.value.trim()}"`;
      resultsEl.appendChild(empty);
      return;
    }

    let lastGroup = "";
    filtered.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        const header = document.createElement("div");
        header.className = "web-cmdk__group";
        header.textContent = item.group;
        resultsEl.appendChild(header);
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "web-cmdk__item";
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", idx === activeIndex ? "true" : "false");

      const labelSpan = document.createElement("span");
      labelSpan.textContent = item.label;
      const metaSpan = document.createElement("span");
      metaSpan.className = "web-cmdk__item-meta";
      metaSpan.textContent = item.meta;
      btn.append(labelSpan, metaSpan);

      btn.addEventListener("mouseenter", () => {
        activeIndex = idx;
        updateSelection();
      });
      btn.addEventListener("click", () => item.run());
      resultsEl.appendChild(btn);
    });
  };

  const updateSelection = () => {
    const items = resultsEl.querySelectorAll<HTMLButtonElement>(".web-cmdk__item");
    items.forEach((el, idx) => {
      const selected = idx === activeIndex;
      el.setAttribute("aria-selected", selected ? "true" : "false");
      if (selected) el.scrollIntoView({ block: "nearest" });
    });
  };

  const open = () => {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.hidden = false;
    document.body.style.overflow = "hidden";
    input.value = "";
    activeIndex = 0;
    syncThemeStatus();
    render();
    requestAnimationFrame(() => input.focus());
  };

  document.querySelectorAll<HTMLElement>("[data-cmdk-open]").forEach((btn) => {
    btn.addEventListener("click", open);
  });

  root.querySelectorAll<HTMLElement>("[data-cmdk-close]").forEach((el) => {
    el.addEventListener("click", close);
  });

  input.addEventListener("input", () => {
    activeIndex = 0;
    render();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (filtered.length > 0) {
        activeIndex = (activeIndex + 1) % filtered.length;
        updateSelection();
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (filtered.length > 0) {
        activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
        updateSelection();
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      filtered[activeIndex]?.run();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  });

  window.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (root.hidden) open();
      else close();
    } else if (event.key === "Escape" && !root.hidden) {
      event.preventDefault();
      close();
    }
  });

  window.addEventListener(THEME_CHANGE_EVENT, syncThemeStatus);
}

initChrome();
