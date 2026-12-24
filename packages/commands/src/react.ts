import { useSyncExternalStore } from "react";
import { getPinnedCommands, subscribePinnedCommands } from "./pinned";
import { getRecentCommands, subscribeRecentCommands } from "./recents";

export function useRecentCommands(): string[] {
  return useSyncExternalStore(subscribeRecentCommands, getRecentCommands);
}

export function usePinnedCommands(): string[] {
  return useSyncExternalStore(subscribePinnedCommands, getPinnedCommands);
}
