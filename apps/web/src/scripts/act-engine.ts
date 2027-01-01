import {
  BASALT_EASE,
  BASALT_UI_EASE,
  ensureGsapPlugins,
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
  const primaryRule = root.querySelector<SVGSVGElement>(
    '[data-speed-rule="primary"]',
  );
  const methodRule = root.querySelector<SVGSVGElement>(
    '[data-speed-rule="method"]',
  );
  const formatsRule = root.querySelector<SVGSVGElement>(
    '[data-speed-rule="formats"]',
  );
  const primaryPaths = Array.from(
    primaryRule?.querySelectorAll<SVGPathElement>("[data-speed-draw]") ?? [],
  );
  const methodPaths = Array.from(
    methodRule?.querySelectorAll<SVGPathElement>("[data-speed-draw]") ?? [],
  );
  const formatsPaths = Array.from(
    formatsRule?.querySelectorAll<SVGPathElement>("[data-speed-draw]") ?? [],
  );
  const metrics = Array.from(
    root.querySelectorAll<HTMLElement>("[data-speed-metric]"),
  );
  const counters = Array.from(
    root.querySelectorAll<HTMLElement>("[data-speed-counter]"),
  );
  const panels = Array.from(
    root.querySelectorAll<HTMLElement>("[data-speed-panel]"),
  );
  const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-speed-row]"));
  const bars = Array.from(root.querySelectorAll<HTMLElement>("[data-speed-bar]"));
  const formats = Array.from(
    root.querySelectorAll<HTMLElement>("[data-speed-format]"),
  );
  const formatsRoot = root.querySelector<HTMLElement>("[data-speed-formats]");
  const methodPanel = methodRule?.closest<HTMLElement>("[data-speed-panel]");

  const { gsap, ScrollTrigger } = ensureGsapPlugins();

  const restoreFinalCounters = () => {
    counters.forEach((el) => {
      const finalText = el.dataset.final;
      if (finalText !== undefined) el.textContent = finalText;
    });
  };

  // --- Typographic focus-dimming on the plain-file formats ---
  let pointerFormat: HTMLElement | null = null;
  let focusFormat: HTMLElement | null = null;

  const syncFormatFocus = () => {
    const active = pointerFormat ?? focusFormat;
    formats.forEach((item) => {
      item.classList.toggle("is-active", item === active);
      item.classList.toggle("is-dimmed", active !== null && item !== active);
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
        stagger: 0.055,
      },
    );
  };

  const mm = gsap.matchMedia();

  mm.add("(prefers-reduced-motion: no-preference)", () => {
    const triggers: ReturnType<typeof ScrollTrigger.create>[] = [];
    const proxyTweens: ReturnType<typeof gsap.to>[] = [];

    const hasPassedViewport = (el: Element, threshold = 0.88) => {
      const rect = el.getBoundingClientRect();
      return rect.top < window.innerHeight * threshold;
    };

    // --- Band 1: Primary hairline draw-in + monumental figures + numeric ticks ---
    let metricsPlayed = false;

    if (primaryPaths.length > 0) {
      gsap.set(primaryPaths, { drawSVG: "0%" });
    }
    if (metrics.length > 0) {
      gsap.set(metrics, { y: 32, opacity: 0 });
    }

    const playMetrics = (instant = false) => {
      if (metricsPlayed) return;
      metricsPlayed = true;

      if (instant) {
        drawRule(primaryPaths, true);
        if (metrics.length > 0)
          gsap.set(metrics, { clearProps: "transform,opacity" });
        restoreFinalCounters();
        return;
      }

      drawRule(primaryPaths, false);

      if (metrics.length > 0) {
        gsap.to(metrics, {
          y: 0,
          opacity: 1,
          duration: 0.7,
          stagger: 0.12,
          delay: 0.08,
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

        const tween = gsap.to(proxy, {
          value: 1,
          duration: tokens.some((token) => token.decimals > 0) ? 1.05 : 0.78,
          delay: 0.14 + index * 0.12,
          ease: BASALT_UI_EASE,
          onUpdate: () => {
            el.textContent = renderCounterAt(finalText, tokens, proxy.value);
          },
          onComplete: () => {
            el.textContent = finalText;
          },
        });
        proxyTweens.push(tween);
      });
    };

    const metricsAnchor =
      root.querySelector<HTMLElement>("[data-speed-metrics]") ?? root;

    if (hasPassedViewport(metricsAnchor, 0.9)) {
      const rect = metricsAnchor.getBoundingClientRect();
      // If scrolled completely past via hash jump, snap clean; if visible, animate in.
      playMetrics(rect.bottom < 0);
    } else {
      triggers.push(
        ScrollTrigger.create({
          trigger: metricsAnchor,
          start: "top 86%",
          once: true,
          invalidateOnRefresh: true,
          onEnter: () => playMetrics(false),
        }),
      );
    }

    // --- Benchmark panels: rise, stagger rows, grow comparison ranges ---
    const playPanel = (panel: HTMLElement, instant = false) => {
      if (panel.dataset.speedPlayed === "true") return;
      panel.dataset.speedPlayed = "true";

      const panelRows = rows.filter((row) => panel.contains(row));
      const panelBars = bars.filter((bar) => panel.contains(bar));
      const panelRulePaths =
        panel === methodPanel ? methodPaths : [];

      if (instant) {
        gsap.set(panel, { clearProps: "transform,opacity" });
        if (panelRows.length > 0)
          gsap.set(panelRows, { clearProps: "transform,opacity" });
        if (panelBars.length > 0)
          gsap.set(panelBars, { clearProps: "transform" });
        drawRule(panelRulePaths, true);
        return;
      }

      if (panelRulePaths.length > 0) drawRule(panelRulePaths, false);

      gsap.to(panel, {
        y: 0,
        opacity: 1,
        duration: 0.68,
        ease: BASALT_UI_EASE,
        clearProps: "transform,opacity",
      });
      if (panelRows.length > 0) {
        gsap.to(panelRows, {
          y: 0,
          opacity: 1,
          duration: 0.5,
          stagger: 0.045,
          delay: 0.06,
          ease: BASALT_UI_EASE,
          clearProps: "transform,opacity",
        });
      }
      if (panelBars.length > 0) {
        gsap.to(panelBars, {
          scaleX: 1,
          duration: 0.9,
          stagger: 0.06,
          delay: 0.14,
          ease: BASALT_EASE,
          clearProps: "transform",
        });
      }
    };

    panels.forEach((panel) => {
      if (panel === methodPanel && methodPaths.length > 0) {
        gsap.set(methodPaths, { drawSVG: "0%" });
      }
      gsap.set(panel, { y: 28, opacity: 0 });
      const panelRows = rows.filter((row) => panel.contains(row));
      const panelBars = bars.filter((bar) => panel.contains(bar));
      if (panelRows.length > 0) {
        gsap.set(panelRows, { y: 14, opacity: 0 });
      }
      if (panelBars.length > 0) {
        gsap.set(panelBars, { scaleX: 0 });
      }

      if (hasPassedViewport(panel, 0.92)) {
        const rect = panel.getBoundingClientRect();
        playPanel(panel, rect.bottom < 0);
      } else {
        triggers.push(
          ScrollTrigger.create({
            trigger: panel,
            start: "top 88%",
            once: true,
            invalidateOnRefresh: true,
            onEnter: () => playPanel(panel, false),
          }),
        );
      }
    });

    // --- Band 2: Plain-file ownership rule + staggered format strip ---
    let formatsPlayed = false;

    if (formatsPaths.length > 0) {
      gsap.set(formatsPaths, { drawSVG: "0%" });
    }
    if (formats.length > 0) {
      gsap.set(formats, { y: 16, opacity: 0 });
    }

    const playFormats = (instant = false) => {
      if (formatsPlayed) return;
      formatsPlayed = true;

      if (instant) {
        drawRule(formatsPaths, true);
        if (formats.length > 0)
          gsap.set(formats, { clearProps: "transform,opacity" });
        return;
      }

      drawRule(formatsPaths, false);

      if (formats.length > 0) {
        gsap.to(formats, {
          y: 0,
          opacity: 1,
          duration: 0.58,
          stagger: 0.05,
          delay: 0.06,
          ease: BASALT_UI_EASE,
          clearProps: "transform,opacity",
        });
      }
    };

    if (formatsRoot) {
      if (hasPassedViewport(formatsRoot, 0.92)) {
        const rect = formatsRoot.getBoundingClientRect();
        playFormats(rect.bottom < 0);
      } else {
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
      if (window.location.hash === "#speed") {
        window.requestAnimationFrame(() => {
          playMetrics(false);
          panels.forEach((panel) => {
            if (hasPassedViewport(panel, 1.0)) playPanel(panel, false);
          });
          if (formatsRoot && hasPassedViewport(formatsRoot, 1.0)) {
            playFormats(false);
          }
        });
        return;
      }
      if (hasPassedViewport(metricsAnchor, 1.0)) playMetrics(true);
      panels.forEach((panel) => {
        if (hasPassedViewport(panel, 1.0)) playPanel(panel, true);
      });
      if (formatsRoot && hasPassedViewport(formatsRoot, 1.0)) playFormats(true);
    };

    window.addEventListener("hashchange", onHashChange);
    scheduleScrollRefresh();

    return () => {
      window.removeEventListener("hashchange", onHashChange);
      triggers.forEach((t) => t.kill());
      proxyTweens.forEach((t) => t.kill());
      gsap.killTweensOf([
        ...primaryPaths,
        ...methodPaths,
        ...formatsPaths,
        ...metrics,
        ...panels,
        ...rows,
        ...bars,
        ...formats,
      ]);
      drawRule(primaryPaths, true);
      drawRule(methodPaths, true);
      drawRule(formatsPaths, true);
      gsap.set([...metrics, ...panels, ...rows], {
        clearProps: "transform,opacity",
      });
      gsap.set(bars, { clearProps: "transform" });
      gsap.set(formats, { clearProps: "transform,opacity" });
      restoreFinalCounters();
    };
  });
}
