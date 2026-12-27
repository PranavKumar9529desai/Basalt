import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Flip } from "gsap/Flip";
import { SplitText } from "gsap/SplitText";

let registered = false;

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
    registered = true;
  }
  return { gsap, ScrollTrigger, Flip, SplitText };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
