import { readyFor, SURFACES } from "./probe-surfaces";

export function nextFrame(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => resolve());
  return promise;
}

/** Polling fallback prevents a hidden window from holding a CDP call forever. */
export async function waitTick(): Promise<void> {
  await Promise.race([
    nextFrame(),
    new Promise<void>((resolve) => window.setTimeout(resolve, 50)),
  ]);
}

export async function waitForReady(surface: string, timeoutMs = 3_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    if (readyFor(surface)) return;
    if (performance.now() > deadline) {
      throw new Error(
        `surface "${surface}" was not ready within ${timeoutMs}ms; ` +
          `known surfaces: ${Object.keys(SURFACES).join(", ")}`,
      );
    }
    await waitTick();
  }
}

export async function waitForClosed(surface: string, timeoutMs = 3_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    if (!readyFor(surface)) return;
    if (performance.now() > deadline) {
      throw new Error(`surface "${surface}" did not close within ${timeoutMs}ms`);
    }
    await waitTick();
  }
}
