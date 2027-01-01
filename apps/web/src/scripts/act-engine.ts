import {
  BASALT_EASE,
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
  scheduleScrollRefresh,
} from "../lib/motion";

const root = document.querySelector<HTMLElement>("[data-speed-root]");

function parseCounterTokens(text: string) {
  return Array.from(text.matchAll(/\d[\d,]*(?:\.\d+)?/g)).map((match) => {
    const raw = match[0];
    const decimalAt = raw.indexOf(".");
    const decimals = decimalAt >= 0 ? raw.length - decimalAt - 1 : 0;
    return {
      start: match.index ?? 0,
      end: (match.index ?? 0) + raw.length,
      target: Number(raw.replace(/,/g, "")),
      decimals,
      hasComma: raw.includes(","),
    };
  });
}

function renderCounterAt(
  text: string,
  tokens: ReturnType<typeof parseCounterTokens>,
  progress: number,
): string {
  if (tokens.length === 0) return text;
  let out = "";
  let cursor = 0;
  for (const token of tokens) {
    out += text.slice(cursor, token.start);
    const value = token.target * progress;
    let formatted =
      token.decimals > 0
        ? value.toFixed(token.decimals)
        : Math.round(value).toString();
    if (token.hasComma) {
      formatted = Number(formatted).toLocaleString("en-US", {
        minimumFractionDigits: token.decimals,
        maximumFractionDigits: token.decimals,
      });
    }
    out += formatted;
    cursor = token.end;
  }
  return out + text.slice(cursor);
}

if (root) {
  const rulePaths = (name: string) =>
    Array.from(
      root.querySelectorAll<SVGPathElement>(
        `[data-speed-rule="${name}"] [data-speed-draw]`,
      ),
    );
  const primaryPaths = rulePaths("primary");
  const scalePaths = rulePaths("scale");
  const formatsPaths = rulePaths("formats");

  const claimsRoot =
    root.querySelector<HTMLElement>("[data-speed-claims]") ??
    root.querySelector<HTMLElement>(".speed-claims-wrap");
  const metrics = Array.from(
    root.querySelectorAll<HTMLElement>("[data-speed-metric]"),
  );
  const counters = Array.from(
    root.querySelectorAll<HTMLElement>("[data-speed-counter]"),
  );

  const tabsWrap = root.querySelector<HTMLElement>("[data-speed-tabs]");
  const tabs = Array.from(
    tabsWrap?.querySelectorAll<HTMLButtonElement>("[data-speed-tab]") ?? [],
  );
  const tabIndicator = root.querySelector<HTMLElement>("[data-speed-tab-indicator]");
  const tierWrap = root.querySelector<HTMLElement>("[data-speed-tiers]");
  const panels = Array.from(
    root.querySelectorAll<HTMLElement>("[data-speed-tier-panel]"),
  );

  const scalePanel = root.querySelector<HTMLElement>("[data-speed-panel]");
  const scaleIntro = scalePanel
    ? Array.from(
        scalePanel.querySelectorAll<HTMLElement>(
          ".speed-panel__head, .speed-legend, .speed-scale__group, .speed-compare-note",
        ),
      )
    : [];

  const formatsRoot = root.querySelector<HTMLElement>("[data-speed-formats]");
  const formats = Array.from(
    root.querySelectorAll<HTMLElement>("[data-speed-format]"),
  );
  const nerd = root.querySelector<HTMLDetailsElement>("[data-speed-nerd]");

  const { gsap, ScrollTrigger, Flip } = ensureGsapPlugins();

  const barTargets = (container: HTMLElement) =>
    Array.from(
      container.querySelectorAll<HTMLElement>(
        "[data-speed-fill], [data-speed-band]",
      ),
    );

  const playBars = (
    container: HTMLElement,
    options: { animate: boolean; delay?: number; stagger?: number },
  ) => {
    const bars = barTargets(container);
    if (bars.length === 0) return;
    gsap.killTweensOf(bars);
    if (!options.animate) {
      gsap.set(bars, { clearProps: "transform" });
      return;
    }
    gsap.fromTo(
      bars,
      { scaleX: 0 },
      {
        scaleX: 1,
        duration: 0.85,
        ease: BASALT_EASE,
        delay: options.delay ?? 0,
        stagger: options.stagger ?? 0.035,
        clearProps: "transform",
      },
    );
  };

  const restoreFinalCounters = () => {
    counters.forEach((el) => {
      const finalText = el.dataset.final;
      if (finalText !== undefined) el.textContent = finalText;
    });
  };

  // --- Tier tab state, Flip indicator, and chart re-animation ---
  const defaultTierId = root.dataset.speedDefaultTier;
  const defaultTierIndex = Math.max(
    0,
    panels.findIndex((panel) => panel.dataset.speedTierPanel === defaultTierId),
  );
  let activeTier = defaultTierIndex;

  const moveTabIndicator = (targetTab: HTMLButtonElement | undefined, animate: boolean) => {
    if (!tabIndicator || !targetTab) return;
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
      duration: 0.34,
      ease: BASALT_UI_EASE,
      scale: true,
    });
  };

  const selectTier = (
    index: number,
    options: { animate?: boolean; focus?: boolean } = {},
  ) => {
    if (tabs.length === 0) return;
    const next = Math.max(0, Math.min(tabs.length - 1, index));
    const previous = activeTier;
    const animate =
      options.animate !== false && previous !== next && !prefersReducedMotion();
    activeTier = next;

    tabs.forEach((tab, tabIndex) => {
      const active = tabIndex === next;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
    });

    const activeTab = tabs[next];
    if (options.focus && activeTab) {
      activeTab.focus();
    } else if (activeTab && tabsWrap && tabsWrap.scrollWidth > tabsWrap.clientWidth) {
      activeTab.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
    }

    panels.forEach((panel, panelIndex) => {
      panel.hidden = panelIndex !== next;
    });

    moveTabIndicator(activeTab, animate);

    const activePanel = panels[next];
    if (!activePanel || !animate) return;

    const rises = Array.from(
      activePanel.querySelectorAll<HTMLElement>("[data-speed-rise]"),
    );
    if (rises.length > 0) {
      gsap.killTweensOf(rises);
      gsap.fromTo(
        rises,
        { y: 10, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.42,
          stagger: 0.045,
          ease: BASALT_UI_EASE,
          clearProps: "transform,opacity",
        },
      );
    }
    playBars(activePanel, { animate: true, delay: 0.05 });
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTier(index));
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
      selectTier(target, { focus: true });
    });
  });

  selectTier(defaultTierIndex, { animate: false });

  // --- Plain-file formats focus dimming ---
  let pointerFormat: HTMLElement | null = null;
  let focusFormat: HTMLElement | null = null;

  const syncFormatFocus = () => {
    const active = pointerFormat ?? focusFormat;
    formats.forEach((item) => {
      item.classList.toggle("is-active", item === active);
      item.classList.toggle("is-dimmed", active !== null && active !== item);
    });
  };

  formatsRoot?.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const target = (event.target as Element | null)?.closest<HTMLElement>(
      "[data-speed-format]",
    );
    pointerFormat = target && formatsRoot.contains(target) ? target : null;
    syncFormatFocus();
  });

  formatsRoot?.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch") return;
    pointerFormat = null;
    syncFormatFocus();
  });

  formats.forEach((item) => {
    item.addEventListener("focus", () => {
      focusFormat = item;
      syncFormatFocus();
    });
    item.addEventListener("blur", () => {
      if (focusFormat === item) focusFormat = null;
      syncFormatFocus();
    });
  });

  nerd?.addEventListener("toggle", () => {
    scheduleScrollRefresh();
  });

  const mm = gsap.matchMedia();

  mm.add("(prefers-reduced-motion: no-preference)", () => {
    const triggers: ReturnType<typeof ScrollTrigger.create>[] = [];
    const proxyTweens: ReturnType<typeof gsap.to>[] = [];

    const hasPassedViewport = (el: Element, threshold = 0.9) => {
      const rect = el.getBoundingClientRect();
      return rect.top < window.innerHeight * threshold;
    };

    const playIfPassed = (el: Element | null, play: (instant: boolean) => void, threshold = 0.9) => {
      if (!el) return;
      if (!hasPassedViewport(el, threshold)) return;
      const rect = el.getBoundingClientRect();
      play(rect.bottom < 0);
    };

    const drawRule = (paths: SVGPathElement[], instant: boolean) => {
      if (paths.length === 0) return;
      gsap.killTweensOf(paths);
      if (instant) {
        gsap.set(paths, { drawSVG: "100%" });
        return;
      }
      gsap.fromTo(
        paths,
        { drawSVG: "0%" },
        {
          drawSVG: "100%",
          duration: 0.9,
          ease: BASALT_EASE,
          stagger: 0.05,
        },
      );
    };

    // --- Band 1: hero rule, ratio claims, counters ---
    let heroPlayed = false;
    if (primaryPaths.length > 0) gsap.set(primaryPaths, { drawSVG: "0%" });
    if (metrics.length > 0) gsap.set(metrics, { y: 28, opacity: 0 });

    const playHero = (instant = false) => {
      if (heroPlayed) return;
      heroPlayed = true;

      if (instant) {
        drawRule(primaryPaths, true);
        if (metrics.length > 0) gsap.set(metrics, { clearProps: "transform,opacity" });
        restoreFinalCounters();
        return;
      }

      drawRule(primaryPaths, false);

      if (metrics.length > 0) {
        gsap.to(metrics, {
          y: 0,
          opacity: 1,
          duration: 0.7,
          stagger: 0.1,
          delay: 0.05,
          ease: BASALT_UI_EASE,
          clearProps: "transform,opacity",
        });
      }

      counters.forEach((el, index) => {
        const finalText = el.dataset.final ?? el.textContent ?? "";
        const tokens = parseCounterTokens(finalText);
        if (tokens.length === 0 || tokens.every((token) => token.target <= 0)) {
          el.textContent = finalText;
          return;
        }
        const proxy = { value: 0 };
        el.textContent = renderCounterAt(finalText, tokens, 0);
        proxyTweens.push(
          gsap.to(proxy, {
            value: 1,
            duration: 0.95,
            delay: 0.12 + index * 0.1,
            ease: BASALT_UI_EASE,
            onUpdate: () => {
              el.textContent = renderCounterAt(finalText, tokens, proxy.value);
            },
            onComplete: () => {
              el.textContent = finalText;
            },
          }),
        );
      });
    };

    if (claimsRoot) {
      playIfPassed(claimsRoot, playHero, 0.92);
      if (!heroPlayed) {
        triggers.push(
          ScrollTrigger.create({
            trigger: claimsRoot,
            start: "top 86%",
            once: true,
            invalidateOnRefresh: true,
            onEnter: () => playHero(false),
          }),
        );
      }
    }

    // --- Band 2: three-vault charts ---
    let tierPlayed = false;
    const tierHead = tierWrap?.querySelector<HTMLElement>(".speed-tiers__head");
    const tierChrome = [tierHead, tabsWrap].filter(
      (el): el is HTMLElement => el instanceof HTMLElement,
    );
    const firstPanel = panels[activeTier];
    const firstRises = firstPanel
      ? Array.from(firstPanel.querySelectorAll<HTMLElement>("[data-speed-rise]"))
      : [];
    const tierInitialRises = [...tierChrome, ...firstRises];

    if (tierInitialRises.length > 0) {
      gsap.set(tierInitialRises, { y: 16, opacity: 0 });
    }
    if (firstPanel) gsap.set(barTargets(firstPanel), { scaleX: 0 });

    const playTier = (instant = false) => {
      if (tierPlayed) return;
      tierPlayed = true;
      const activePanel = panels[activeTier];
      const rises = activePanel
        ? Array.from(activePanel.querySelectorAll<HTMLElement>("[data-speed-rise]"))
        : [];
      const targets = [...tierChrome, ...rises];

      if (instant) {
        if (targets.length > 0) gsap.set(targets, { clearProps: "transform,opacity" });
        if (activePanel) playBars(activePanel, { animate: false });
        return;
      }

      if (targets.length > 0) {
        gsap.to(targets, {
          y: 0,
          opacity: 1,
          duration: 0.56,
          stagger: 0.045,
          ease: BASALT_UI_EASE,
          clearProps: "transform,opacity",
        });
      }
      if (activePanel) playBars(activePanel, { animate: true, delay: 0.1 });
    };

    if (tierWrap) {
      playIfPassed(tierWrap, playTier, 0.92);
      if (!tierPlayed) {
        triggers.push(
          ScrollTrigger.create({
            trigger: tierWrap,
            start: "top 88%",
            once: true,
            invalidateOnRefresh: true,
            onEnter: () => playTier(false),
          }),
        );
      }
    }

    // --- Band 3: scaling story ---
    let scalePlayed = false;
    if (scalePanel) {
      if (scalePaths.length > 0) gsap.set(scalePaths, { drawSVG: "0%" });
      if (scaleIntro.length > 0) gsap.set(scaleIntro, { y: 14, opacity: 0 });
      gsap.set(barTargets(scalePanel), { scaleX: 0 });
    }

    const playScale = (instant = false) => {
      if (scalePlayed || !scalePanel) return;
      scalePlayed = true;

      if (instant) {
        drawRule(scalePaths, true);
        if (scaleIntro.length > 0) gsap.set(scaleIntro, { clearProps: "transform,opacity" });
        playBars(scalePanel, { animate: false });
        return;
      }

      drawRule(scalePaths, false);
      if (scaleIntro.length > 0) {
        gsap.to(scaleIntro, {
          y: 0,
          opacity: 1,
          duration: 0.55,
          stagger: 0.05,
          ease: BASALT_UI_EASE,
          clearProps: "transform,opacity",
        });
      }
      playBars(scalePanel, { animate: true, delay: 0.12, stagger: 0.03 });
    };

    if (scalePanel) {
      playIfPassed(scalePanel, playScale, 0.92);
      if (!scalePlayed) {
        triggers.push(
          ScrollTrigger.create({
            trigger: scalePanel,
            start: "top 88%",
            once: true,
            invalidateOnRefresh: true,
            onEnter: () => playScale(false),
          }),
        );
      }
    }

    // --- Band 4: plain-file ownership strip ---
    let formatsPlayed = false;
    if (formatsPaths.length > 0) gsap.set(formatsPaths, { drawSVG: "0%" });
    if (formats.length > 0) gsap.set(formats, { y: 16, opacity: 0 });

    const playFormats = (instant = false) => {
      if (formatsPlayed) return;
      formatsPlayed = true;

      if (instant) {
        drawRule(formatsPaths, true);
        if (formats.length > 0) gsap.set(formats, { clearProps: "transform,opacity" });
        return;
      }

      drawRule(formatsPaths, false);
      if (formats.length > 0) {
        gsap.to(formats, {
          y: 0,
          opacity: 1,
          duration: 0.58,
          stagger: 0.05,
          delay: 0.05,
          ease: BASALT_UI_EASE,
          clearProps: "transform,opacity",
        });
      }
    };

    if (formatsRoot) {
      playIfPassed(formatsRoot, playFormats, 0.92);
      if (!formatsPlayed) {
        triggers.push(
          ScrollTrigger.create({
            trigger: formatsRoot,
            start: "top 88%",
            once: true,
            invalidateOnRefresh: true,
            onEnter: () => playFormats(false),
          }),
        );
      }
    }

    const onHashChange = () => {
      window.requestAnimationFrame(() => {
        playIfPassed(claimsRoot, playHero, 1);
        playIfPassed(tierWrap, playTier, 1);
        playIfPassed(scalePanel, playScale, 1);
        playIfPassed(formatsRoot, playFormats, 1);
      });
    };

    window.addEventListener("hashchange", onHashChange);
    scheduleScrollRefresh();

    return () => {
      window.removeEventListener("hashchange", onHashChange);
      triggers.forEach((trigger) => trigger.kill());
      proxyTweens.forEach((tween) => tween.kill());
      gsap.killTweensOf([
        ...primaryPaths,
        ...scalePaths,
        ...formatsPaths,
        ...metrics,
        ...tierInitialRises,
        ...scaleIntro,
        ...formats,
        ...panels.flatMap((panel) => barTargets(panel)),
        ...(scalePanel ? barTargets(scalePanel) : []),
      ]);
      drawRule(primaryPaths, true);
      drawRule(scalePaths, true);
      drawRule(formatsPaths, true);
      gsap.set([...metrics, ...tierInitialRises, ...scaleIntro, ...formats], {
        clearProps: "transform,opacity",
      });
      panels.forEach((panel) => {
        gsap.set(barTargets(panel), { clearProps: "transform" });
      });
      if (scalePanel) gsap.set(barTargets(scalePanel), { clearProps: "transform" });
      restoreFinalCounters();
    };
  });
}

export {};
