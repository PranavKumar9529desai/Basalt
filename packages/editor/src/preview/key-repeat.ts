import { editorBenchmarkState } from "../perf/benchmarkState";

let keyRepeating = false;
let lastKey: string | null = null;
let lastKeyTime = 0;

export function setKeyRepeating(repeating: boolean): void {
  keyRepeating = repeating;
  if (!repeating) {
    lastKey = null;
    lastKeyTime = 0;
  }
}

export function handleKeyDownRepeat(e: KeyboardEvent): boolean {
  const now = performance.now();
  if (
    e.repeat ||
    (lastKey === e.key && now - lastKeyTime > 0 && now - lastKeyTime <= 65)
  ) {
    keyRepeating = true;
  }
  lastKey = e.key;
  lastKeyTime = now;
  return keyRepeating;
}

export function handleKeyUpRepeat(e?: KeyboardEvent): void {
  if (!e || lastKey === e.key || keyRepeating) {
    setKeyRepeating(false);
  }
}

export function isKeyRepeatActive(): boolean {
  return keyRepeating || editorBenchmarkState.holdActive;
}
