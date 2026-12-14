import type { ViewServices } from "../types/index";

let current: ViewServices | null = null;
const listeners = new Set<() => void>();

/** The installed services, or `null` before the shell has installed them. */
export function getViewServices(): ViewServices | null {
  return current;
}

/**
 * Install the workbench services. The shell calls this synchronously while
 * rendering, before any dock or pane body mounts. Re-installing the same
 * object is a no-op.
 */
export function installViewServices(services: ViewServices | null): void {
  if (current === services) return;
  current = services;
  for (const listener of listeners) listener();
}

export function subscribeViewServices(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
