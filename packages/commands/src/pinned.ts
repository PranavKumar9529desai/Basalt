import { Emitter } from "@workspace/utils";
import { useSyncExternalStore } from "react";

export interface PinnedStorageAdapter {
  getPinned: () => string[];
  setPinned: (ids: string[]) => void;
}

export type PinChangeListener = () => void;
// Lazy: the packaged chunk graph can evaluate this module before the
// utils chunk that defines `Emitter` (TDZ on the class binding).
let pinChangeEmitter: Emitter<void> | null = null;
function emitter(): Emitter<void> {
  return (pinChangeEmitter ??= new Emitter<void>());
}

function notifyListeners(): void {
  emitter().fire();
}

let activeAdapter: PinnedStorageAdapter | null = null;
let fallbackMemoryPinned: string[] = [];

export function subscribePinnedCommands(listener: PinChangeListener): () => void {
  const sub = emitter().event(listener);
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
