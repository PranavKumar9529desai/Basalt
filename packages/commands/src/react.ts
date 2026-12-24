import { useSyncExternalStore } from "react";
import { getPinnedCommands, subscribePinnedCommands } from "./pinned";
import { getRecentCommands, subscribeRecentCommands } from "./recents";

export { resolveIcon } from "@workspace/ui/components/icons";

export function useRecentCommands(): string[] {
  return useSyncExternalStore(subscribeRecentCommands, getRecentCommands);
}

export function usePinnedCommands(): string[] {
  return useSyncExternalStore(subscribePinnedCommands, getPinnedCommands);
}
