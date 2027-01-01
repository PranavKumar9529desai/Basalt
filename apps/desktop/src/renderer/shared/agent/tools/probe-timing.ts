import { readyFor, SURFACES } from "./probe-surfaces";
import { assertWindowVisible, nextFrameSafe } from "./visibility";

export function nextFrame(operation = "probe"): Promise<void> {
  return nextFrameSafe(operation);
}

/** Polling fallback prevents a hidden window from holding a CDP call forever. */
export function waitTick(operation = "probe"): Promise<void> {
  assertWindowVisible(operation);
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve();
    }, 50);
    nextFrameSafe(operation).then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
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
    await waitTick("probe");
  }
}

export async function waitForClosed(surface: string, timeoutMs = 3_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    if (!readyFor(surface)) return;
    if (performance.now() > deadline) {
      throw new Error(`surface "${surface}" did not close within ${timeoutMs}ms`);
    }
    await waitTick("probe");
  }
}
