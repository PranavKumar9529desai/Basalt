import { Emitter, type Event } from "@workspace/utils";
import { useSyncExternalStore } from "react";

export interface PinnedStorageAdapter {
  getPinned: () => string[];
  setPinned: (ids: string[]) => void;
}

export type PinChangeListener = () => void;
const pinChangeEmitter = new Emitter<void>();

export const onDidChangePinnedCommands: Event<void> = pinChangeEmitter.event;

function notifyListeners(): void {
  pinChangeEmitter.fire();
}

let activeAdapter: PinnedStorageAdapter | null = null;
let fallbackMemoryPinned: string[] = [];

export function subscribePinnedCommands(listener: PinChangeListener): () => void {
  const sub = pinChangeEmitter.event(listener);
  return () => {
    sub.dispose();
  };
}

export function usePinnedCommands(): string[] {
  return useSyncExternalStore(subscribePinnedCommands, getPinnedCommands);
}

export function setPinnedStorageAdapter(adapter: PinnedStorageAdapter | null): void {
  activeAdapter = adapter;
  notifyListeners();
}

export function getPinnedCommands(): string[] {
  if (activeAdapter) return activeAdapter.getPinned();
  return fallbackMemoryPinned;
}

export function setPinnedCommands(ids: string[]): void {
  fallbackMemoryPinned = [...new Set(ids)];
  if (activeAdapter) {
    activeAdapter.setPinned(fallbackMemoryPinned);
  }
  notifyListeners();
}

export function togglePinnedCommand(id: string): void {
  const current = getPinnedCommands();
  const next = current.includes(id)
    ? current.filter((pinnedId) => pinnedId !== id)
    : [...current, id];
  setPinnedCommands(next);
}

export function isPinnedCommand(id: string): boolean {
  return getPinnedCommands().includes(id);
}

export function clearPinnedCommands(): void {
  setPinnedCommands([]);
}
