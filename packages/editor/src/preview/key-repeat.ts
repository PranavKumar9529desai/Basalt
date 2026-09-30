import { editorBenchmarkState } from "../perf/benchmarkState";

let keyRepeating = false;
let lastKey: string | null = null;
let lastKeyTime = 0;
let framePending = false;
let rafId: number | null = null;
let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
// The coalescing extension's domEventHandlers and PreviewScheduler's own
// contentDOM listener both handle the same DOM event. Memoized per event object
// so the second call cannot re-derive state and trip the 65ms same-key window.
let lastEvent: KeyboardEvent | null = null;
let lastEventResult = false;

export function setKeyRepeating(repeating: boolean): void {
  keyRepeating = repeating;
  if (!repeating) {
    lastKey = null;
    lastKeyTime = 0;
    clearFramePending();
  }
}

export function isFramePending(): boolean {
  return framePending;
}

export function markFramePending(): void {
  clearFramePending();
  framePending = true;
  // Two fences: rAF for the normal path, a timer for when rAF is starved
  // (occluded window) and would otherwise let the queue rebuild.
  rafId = requestAnimationFrame(clearFramePending);
  fallbackTimer = setTimeout(clearFramePending, 40);
}

export function clearFramePending(): void {
  framePending = false;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (fallbackTimer !== null) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

export function handleKeyDownRepeat(e: KeyboardEvent): boolean {
  if (e === lastEvent) return lastEventResult;
  const now = performance.now();
  if (
    e.repeat ||
    (lastKey === e.key && now - lastKeyTime > 0 && now - lastKeyTime <= 65)
  ) {
    keyRepeating = true;
  }
  lastKey = e.key;
  lastKeyTime = now;
  lastEvent = e;
  lastEventResult = keyRepeating;
  return keyRepeating;
}

export function shouldDropRepeatKey(e: KeyboardEvent): boolean {
  if (e.key !== "Backspace" && e.key !== "Delete") {
    handleKeyDownRepeat(e);
    return false;
  }

  const isRepeating = handleKeyDownRepeat(e);
  if (!isRepeating) {
    // Initial press — never drop, start frame window
    markFramePending();
    return false;
  }

  // Auto-repeating deletion key
  if (isFramePending()) {
    // Drop excess repeat event to prevent socket and event loop backlog
    return true;
  }

  markFramePending();
  return false;
}

let lastKeyUpEvent: KeyboardEvent | null = null;
let lastKeyUpResult = false;

export function handleKeyUpRepeat(e?: KeyboardEvent): boolean {
  if (e !== undefined && e === lastKeyUpEvent) return lastKeyUpResult;
  const was = keyRepeating || editorBenchmarkState.holdActive;
  if (!e || lastKey === e.key || keyRepeating) {
    setKeyRepeating(false);
  }
  lastKeyUpEvent = e ?? null;
  lastKeyUpResult = was;
  return was;
}

export function isKeyRepeatActive(): boolean {
  return keyRepeating || editorBenchmarkState.holdActive;
}
