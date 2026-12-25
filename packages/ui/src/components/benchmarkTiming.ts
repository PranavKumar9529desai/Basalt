/** Frame helpers for benchmark specs, kept React-free. */

/** One frame of the browser's paint cadence. */
export function frame(): Promise<void> {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/** Allow post-commit work and a paint to complete before the next measured step. */
export function settle(): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }, 0);
  });
}
