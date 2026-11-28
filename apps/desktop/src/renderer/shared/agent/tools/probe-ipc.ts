/**
 * The probe's IPC timeline: wrap the platform bridge for the measured window
 * and keep the command name plus wall ms per call. The typed surface has no
 * uniform per-endpoint timing hook, so this instruments the one raw transport
 * seam underneath it. Feature call sites use the typed surface.
 *
 * Kept apart from the sampling engine so the wrapper's restore path (the app
 * is left un-instrumented even when a probe throws) is one small module.
 */
import { getPlatform } from "@workspace/platform";

/** The timeline is evidence for a slow surface, not a full IPC log. */
const MAX_INVOKES = 40;

interface InvokeCall {
  name: string;
  ms: number;
}

let originalInvoke: ((...args: unknown[]) => unknown) | null = null;
let platform: { invoke: (...args: unknown[]) => unknown } | null = null;
let count = 0;
let calls: InvokeCall[] = [];

/** `window.basalt` is a frozen contextBridge object; the app's bridge instance is not. */
export function beginInvokeCount(): void {
  platform = getPlatform() as unknown as { invoke: (...args: unknown[]) => unknown };
  originalInvoke = platform.invoke;
  count = 0;
  calls = [];
  platform.invoke = function counted(this: unknown, ...args: unknown[]) {
    const started = performance.now();
    count += 1;
    try {
      return originalInvoke?.apply(this, args);
    } finally {
      if (calls.length < MAX_INVOKES) {
        calls.push({
          name: String(args[0] ?? "?"),
          ms: Math.round((performance.now() - started) * 10) / 10,
        });
      }
    }
  };
}

export function endInvokeCount(): void {
  if (platform && originalInvoke) platform.invoke = originalInvoke;
  platform = null;
  originalInvoke = null;
}

export function invokeTimeline(): { count: number; calls: InvokeCall[] } {
  return { count, calls };
}
