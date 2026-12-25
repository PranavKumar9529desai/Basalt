const QUERY = "(prefers-reduced-motion: reduce)";

/** Read the motion preference once. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(QUERY).matches
  );
}
