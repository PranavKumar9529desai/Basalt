/* Basalt plugin-leaf bridge (iframe side). Zero app imports — this file
 * ships inside the plugin bundle.
 *
 * Contract with the host (`shared/PluginIframeLeaf`):
 * - host→iframe: `{ kind: "basalt:tab", tab }` once, `{ kind: "basalt:event",
 *   name, payload }` per snapshot on the leaf channels, `{ kind:
 *   "basalt:theme", theme: Record<string, string> }` on theme change.
 * - iframe→host: `{ kind: "basalt:ready" }` on boot, `{ kind: "basalt:emit",
 *   name, payload }` for guest-bound ops (create/move/edit/delete/switch).
 *
 * The guest emits snapshots as JSON strings; `payload` arrives either parsed
 * or raw, so both shapes are accepted.
 */

export interface LeafTab {
  id: string;
  path: string;
  title: string;
}

export interface SnapshotEvent {
  uid: string;
  title: string;
  start: string;
  end?: string;
  allDay: boolean;
  description?: string;
}

export interface Snapshot {
  path: string;
  calendars: string[];
  events: SnapshotEvent[];
}

type Listener = (snap: Snapshot | null) => void;

const listeners = new Set<Listener>();
let current: Snapshot | null = null;
let tab: LeafTab | null = null;

export function getTab(): LeafTab | null {
  return tab;
}

export function getSnapshot(): Snapshot | null {
  return current;
}

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  fn(current);
  return () => {
    listeners.delete(fn);
  };
}

function setSnapshot(snap: Snapshot | null) {
  current = snap;
  for (const fn of listeners) fn(snap);
}

export function emit(name: string, payload: unknown) {
  window.parent.postMessage({ kind: "basalt:emit", name, payload }, "*");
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
  if (msg.kind === "basalt:tab") {
    tab = msg.tab as LeafTab;
  } else if (msg.kind === "basalt:event") {
    const raw = msg.payload as string | Snapshot;
    try {
      setSnapshot(typeof raw === "string" ? (JSON.parse(raw) as Snapshot) : raw);
    } catch {
      // Keep last good state on malformed payloads.
    }
  } else if (msg.kind === "basalt:theme") {
    applyTheme(msg.theme as Record<string, string>);
  }
});

window.parent.postMessage({ kind: "basalt:ready" }, "*");
