import { Emitter } from "@workspace/utils";
import { useSyncExternalStore } from "react";

const MAX_RECENT = 100;

export interface RecentStorageAdapter {
  getRecent: () => string[];
  setRecent: (ids: string[]) => void;
}

export type RecentChangeListener = () => void;
const recentChangeEmitter = new Emitter<void>();

function notifyListeners(): void {
  recentChangeEmitter.fire();
}

let activeAdapter: RecentStorageAdapter | null = null;
let fallbackMemoryRecent: string[] = [];

export function normalizeRecentCommands(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    normalized.push(id);
    if (normalized.length === MAX_RECENT) break;
  }
  return normalized;
}

export function subscribeRecentCommands(
  listener: RecentChangeListener,
): () => void {
  const sub = recentChangeEmitter.event(listener);
  return () => {
    sub.dispose();
  };
}

export function useRecentCommands(): string[] {
  return useSyncExternalStore(subscribeRecentCommands, getRecentCommands);
}

export function setRecentStorageAdapter(
  adapter: RecentStorageAdapter | null,
): void {
  activeAdapter = adapter;
  notifyListeners();
}

export function getRecentCommands(): string[] {
  if (activeAdapter) return activeAdapter.getRecent();
  return fallbackMemoryRecent;
}

export function setRecentCommands(ids: readonly string[]): void {
  const next = normalizeRecentCommands(ids);
  fallbackMemoryRecent = next;
  activeAdapter?.setRecent([...next]);
  notifyListeners();
}

export function recordRecentCommand(id: string): void {
  const current = getRecentCommands();
  setRecentCommands([id, ...current.filter((recentId) => recentId !== id)]);
}

export function clearRecentCommands(): void {
  setRecentCommands([]);
}
