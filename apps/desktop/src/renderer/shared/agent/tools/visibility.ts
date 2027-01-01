/**
 * Visibility-safe frame waits for agent tools. Hidden or occluded windows stop
 * animation frames, so waits reject with an explicit window error instead of
 * hanging until a protocol timeout.
 */

export const FRAME_STALL_MS = 750;

export function isDocumentHidden(): boolean {
  if (typeof document === "undefined") return false;
  return document.hidden === true || document.visibilityState === "hidden";
}

export function occludedWindowError(operation: string, detail?: string): Error {
  const suffix = detail ? ` (${detail})` : "";
  return new Error(
    `${operation}: window is hidden or occluded${suffix}; animation frames cannot run. Enable CDP focus emulation (Emulation.setFocusEmulationEnabled) or ask the user to show the window before retrying — do not run focus-stealing window commands.`,
  );
}

export function assertWindowVisible(operation: string): void {
  if (isDocumentHidden()) {
    throw occludedWindowError(operation, "document.hidden");
  }
}

export async function nextFrameSafe(
  operation: string,
  stallMs = FRAME_STALL_MS,
): Promise<void> {
  assertWindowVisible(operation);
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        occludedWindowError(operation, `no frame within ${stallMs}ms`),
      );
    }, stallMs);
    requestAnimationFrame(() => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    });
  });
}

export async function waitFramesSafe(
  count: number,
  operation: string,
  stallMs = FRAME_STALL_MS,
): Promise<void> {
  const frames = Math.max(0, Math.trunc(count));
  for (let i = 0; i < frames; i += 1) {
    await nextFrameSafe(operation, stallMs);
  }
}

export async function awaitWithFrameWatchdog<T>(
  task: Promise<T>,
  operation: string,
  stallMs = FRAME_STALL_MS,
): Promise<T> {
  assertWindowVisible(operation);
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let rafId = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      settled = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    const arm = () => {
      if (settled) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        if (settled) return;
        cleanup();
        reject(
          occludedWindowError(
            operation,
            `no animation frame within ${stallMs}ms`,
          ),
        );
      }, stallMs);
      rafId = requestAnimationFrame(() => {
        if (settled) return;
        arm();
      });
    };
    arm();
    task.then(
      (value) => {
        if (settled) return;
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        cleanup();
        reject(error);
      },
    );
  });
}

export async function waitForConditionSafe(
  check: () => boolean,
  operation: string,
  timeoutMs = 1200,
  stallMs = FRAME_STALL_MS,
): Promise<boolean> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    if (check()) return true;
    if (performance.now() >= deadline) return false;
    await nextFrameSafe(operation, stallMs);
  }
}
