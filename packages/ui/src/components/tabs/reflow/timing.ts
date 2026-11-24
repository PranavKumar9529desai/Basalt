function readToken(name: string, fallback: string): string {
  if (
    typeof document === "undefined" ||
    typeof getComputedStyle !== "function"
  ) {
    return fallback;
  }
  return (
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
    fallback
  );
}

/** Duration of one reflow beat, from the motion.reflow token. */
export function reflowDuration(): number {
  const ms = Number.parseFloat(readToken("--sat-motion-reflow", "140ms"));
  return Number.isFinite(ms) ? ms : 140;
}

/** Easing of one reflow beat, from the motion.easeOut token. */
export function reflowEasing(): string {
  return readToken("--sat-motion-ease-out", "cubic-bezier(0.2, 0, 0, 1)");
}
