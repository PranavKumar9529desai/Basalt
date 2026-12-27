import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Flip } from "gsap/Flip";
import { SplitText } from "gsap/SplitText";

let registered = false;
let refreshWired = false;
let refreshTimer: number | undefined;

export const BASALT_EASE = "expo.out";
export const BASALT_UI_EASE = "power3.out";

export function ensureGsapPlugins(): {
  gsap: typeof gsap;
  ScrollTrigger: typeof ScrollTrigger;
  Flip: typeof Flip;
  SplitText: typeof SplitText;
} {
  if (!registered && typeof window !== "undefined") {
    gsap.registerPlugin(ScrollTrigger, Flip, SplitText);
    ScrollTrigger.config({ ignoreMobileResize: true });
    registered = true;
  }
  if (!refreshWired && typeof window !== "undefined") {
    refreshWired = true;
    const debouncedRefresh = () => {
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        ScrollTrigger.refresh();
        refreshTimer = undefined;
      }, 90);
    };
    window.addEventListener("load", debouncedRefresh, { once: true });
    window.addEventListener("hashchange", debouncedRefresh);
    document.fonts?.ready?.then(debouncedRefresh).catch(() => {});
  }
  return { gsap, ScrollTrigger, Flip, SplitText };
}

export function scheduleScrollRefresh(): void {
  if (typeof window === "undefined") return;
  const { ScrollTrigger } = ensureGsapPlugins();
  if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    ScrollTrigger.refresh();
    refreshTimer = undefined;
  }, 60);
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
