/**
 * Basalt plugin-leaf bridge (iframe side). Zero external/app imports.
 *
 * Contract with host (`shared/PluginIframeLeaf.tsx`):
 * - host -> iframe:
 *     - `{ kind: "basalt:event", name, payload }`
 *     - `{ kind: "basalt:theme", theme }`
 * - iframe -> host:
 *     - `{ kind: "basalt:ready" }`
 *     - `{ kind: "basalt:emit", name, payload }`
 */

export interface PomodoroSnapshot {
  phase: "focus" | "shortBreak" | "longBreak";
  remaining: number;
  focusDuration: number;
  shortBreakDuration: number;
  longBreakDuration: number;
  running: boolean;
  completedPomodoros: number;
  mode: string;
  bgTheme: string;
  ambientSound: string;
  soundEnabled: boolean;
  soundVolume: number;
}

type Listener = (snapshot: PomodoroSnapshot | null) => void;

const listeners = new Set<Listener>();
let currentSnapshot: PomodoroSnapshot | null = null;

export function getSnapshot(): PomodoroSnapshot | null {
  return currentSnapshot;
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  fn(currentSnapshot);
  return () => {
    listeners.delete(fn);
  };
}

function setSnapshot(snapshot: PomodoroSnapshot | null) {
  currentSnapshot = snapshot;
  for (const fn of listeners) {
    fn(snapshot);
  }
}

export function emit(name: string, payload: unknown = "") {
  const serialized = typeof payload === "string" ? payload : JSON.stringify(payload);
  window.parent.postMessage({ kind: "basalt:emit", name, payload: serialized }, "*");
}

export function emitAction(action: Record<string, unknown>) {
  emit("basalt.pomodoro:ui:action", action);
}

export function requestSnapshot() {
  emit("basalt.pomodoro:ui:request", "");
}

function applyTheme(theme: Record<string, string>) {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme)) {
    root.style.setProperty(key, value);
  }
}

window.addEventListener("message", (ev: MessageEvent) => {
  const msg = ev.data as { kind?: string; [k: string]: unknown };
  if (!msg || typeof msg.kind !== "string") return;

  if (msg.kind === "basalt:event") {
    const raw = msg.payload as string | PomodoroSnapshot;
    try {
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as PomodoroSnapshot) : raw;
      if (parsed && typeof parsed === "object") {
        setSnapshot(parsed);
      }
    } catch {
      // Ignore malformed snapshot
    }
  } else if (msg.kind === "basalt:theme") {
    if (msg.theme && typeof msg.theme === "object") {
      applyTheme(msg.theme as Record<string, string>);
    }
  }
});

// Signal ready to host to retrieve theme and initial state
window.parent.postMessage({ kind: "basalt:ready" }, "*");
