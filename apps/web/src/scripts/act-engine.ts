import { ENGINE_OPERATIONS, type EngineOperation } from "../data/acts";
import {
  BASALT_EASE,
  BASALT_UI_EASE,
  ensureGsapPlugins,
  prefersReducedMotion,
} from "../lib/motion";

const root = document.querySelector<HTMLElement>("[data-engine-root]");

if (root) {
  const opsContainer = root.querySelector<HTMLElement>("[data-engine-ops]");
  const panel = root.querySelector<HTMLElement>("#engine-panel");
  const liveLabel = root.querySelector<HTMLElement>("[data-engine-live-label]");
  const liveLatency = root.querySelector<HTMLElement>(
    "[data-engine-live-latency]",
  );
  const liveSummary = root.querySelector<HTMLElement>(
    "[data-engine-live-summary]",
  );
  const buttons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-engine-op]"),
  );
  const layers = Array.from(
    root.querySelectorAll<HTMLElement>("[data-engine-layer]"),
  );
  const nodes = Array.from(
    root.querySelectorAll<SVGElement>("[data-engine-node]"),
  );
  const routes = Array.from(
    root.querySelectorAll<SVGPathElement>("[data-engine-route]"),
  );
  const pulses = Array.from(
    root.querySelectorAll<SVGPathElement>("[data-engine-pulse]"),
  );
  const buses = Array.from(
    root.querySelectorAll<SVGSVGElement>("[data-engine-bus]"),
  );

  const { gsap, ScrollTrigger } = ensureGsapPlugins();

  let motionAllowed = false;
  let pulseTimeline: ReturnType<typeof gsap.timeline> | null = null;

  const selectedButton = buttons.find(
    (button) => button.getAttribute("aria-selected") === "true",
  );
  const selectedId = selectedButton?.getAttribute("data-engine-op");
  const initialIndex = ENGINE_OPERATIONS.findIndex((op) => op.id === selectedId);
  let activeIndex = initialIndex >= 0 ? initialIndex : 0;

  const animateActiveRoute = () => {
    if (!motionAllowed || prefersReducedMotion()) return;
    const activeRoutes = routes.filter((route) =>
      route.classList.contains("is-active"),
    );
    if (activeRoutes.length === 0) return;
    gsap.killTweensOf(activeRoutes);
    gsap.fromTo(
      activeRoutes,
      { strokeDashoffset: 0 },
      {
        strokeDashoffset: -24,
        duration: 0.55,
        ease: BASALT_EASE,
        clearProps: "strokeDashoffset",
      },
    );
  };

  const runPulse = () => {
    if (!motionAllowed || prefersReducedMotion() || pulses.length === 0) return;
    pulseTimeline?.kill();
    pulseTimeline = gsap.timeline();
    pulseTimeline
      .set(pulses, { strokeDashoffset: 100, opacity: 0 })
      .to(pulses, { opacity: 1, duration: 0.08, ease: "none" }, 0)
      .to(pulses, { strokeDashoffset: 16, duration: 0.55, ease: BASALT_EASE }, 0)
      .to(pulses, { opacity: 0, duration: 0.12, ease: "power1.in" }, 0.43);
  };

  const applyOperation = (op: EngineOperation, animate: boolean) => {
    const activeLayers = new Set(op.activeLayers);

    buttons.forEach((button) => {
      const isSelected = button.getAttribute("data-engine-op") === op.id;
      button.classList.toggle("is-active", isSelected);
      button.setAttribute("aria-selected", isSelected ? "true" : "false");
      button.tabIndex = isSelected ? 0 : -1;
    });

    if (panel) panel.setAttribute("aria-labelledby", `engine-op-${op.id}`);
    if (liveLabel) liveLabel.textContent = op.label;
    if (liveLatency) liveLatency.textContent = op.latency;
    if (liveSummary) liveSummary.textContent = op.summary;

    layers.forEach((layer) => {
      const index = Number(layer.getAttribute("data-engine-layer"));
      layer.classList.toggle("is-active", activeLayers.has(index));
    });

    nodes.forEach((node) => {
      const index = Number(node.getAttribute("data-engine-node"));
      node.classList.toggle("is-active", activeLayers.has(index));
    });

    routes.forEach((route) => {
      route.classList.toggle(
        "is-active",
        route.getAttribute("data-engine-route") === op.id,
      );
    });

    buses.forEach((bus) => {
      const activeRoute = bus.querySelector<SVGPathElement>(
        `[data-engine-route="${op.id}"]`,
      );
      const pulse = bus.querySelector<SVGPathElement>("[data-engine-pulse]");
      const d = activeRoute?.getAttribute("d");
      if (pulse && d) pulse.setAttribute("d", d);
    });

    if (animate) {
      animateActiveRoute();
      runPulse();
    }
  };

  const selectIndex = (nextIndex: number, options: { focus?: boolean } = {}) => {
    const count = ENGINE_OPERATIONS.length;
    if (count === 0) return;
    const normalized = ((nextIndex % count) + count) % count;
    const op = ENGINE_OPERATIONS[normalized];
    if (!op) return;
    activeIndex = normalized;
    applyOperation(op, true);
    if (options.focus) {
      const targetButton = buttons.find(
        (button) => button.getAttribute("data-engine-op") === op.id,
      );
      targetButton?.focus();
    }
  };

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.getAttribute("data-engine-op");
      const index = ENGINE_OPERATIONS.findIndex((op) => op.id === id);
      if (index >= 0) selectIndex(index);
    });
  });

  opsContainer?.addEventListener("keydown", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest("[data-engine-op]")) return;

    let nextIndex: number;
    switch (event.key) {
      case "ArrowLeft":
        nextIndex = activeIndex - 1;
        break;
      case "ArrowRight":
        nextIndex = activeIndex + 1;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = ENGINE_OPERATIONS.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    selectIndex(nextIndex, { focus: true });
  });

  const initialOp = ENGINE_OPERATIONS[activeIndex];
  if (initialOp) applyOperation(initialOp, false);

  const mm = gsap.matchMedia();
  mm.add("(prefers-reduced-motion: no-preference)", () => {
    motionAllowed = true;
    const strata = layers;
    if (strata.length === 0) {
      return () => {
        motionAllowed = false;
      };
    }

    gsap.set(strata, { y: 16, opacity: 0 });

    let hasEntered = false;
    const playEntrance = () => {
      if (hasEntered) return;
      hasEntered = true;
      gsap.to(strata, {
        y: 0,
        opacity: 1,
        duration: 0.4,
        stagger: 0.06,
        ease: BASALT_UI_EASE,
        clearProps: "transform,opacity",
      });
      runPulse();
    };

    const trigger = ScrollTrigger.create({
      trigger: root,
      start: "top 82%",
      once: true,
      onEnter: playEntrance,
    });

    if (root.getBoundingClientRect().top < window.innerHeight * 0.82) {
      playEntrance();
    }

    return () => {
      motionAllowed = false;
      trigger.kill();
      pulseTimeline?.kill();
      pulseTimeline = null;
      gsap.killTweensOf(strata);
      gsap.killTweensOf(routes);
      gsap.set([...strata, ...pulses, ...routes], {
        clearProps: "transform,opacity,strokeDashoffset",
      });
    };
  });
}
