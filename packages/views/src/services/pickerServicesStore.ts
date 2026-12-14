import type { PickerServices } from "../types/index";

let current: PickerServices | null = null;
const listeners = new Set<() => void>();

export function getPickerServices(): PickerServices | null {
  return current;
}

export function installPickerServices(services: PickerServices | null): void {
  if (current === services) return;
  current = services;
  for (const listener of listeners) listener();
}

export function subscribePickerServices(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
