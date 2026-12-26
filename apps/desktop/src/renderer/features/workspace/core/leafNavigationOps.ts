import { label, movedPath, type PathMove } from "@workspace/utils";
import type { LeafHistory } from "./LeafHistory";
import {
  historyEntryFromState,
  stateFromHistoryEntry,
  type LeafHistoryEntry,
} from "./LeafNavigation";
import { cloneStateRecord } from "./WorkspaceItem";

export interface LeafNavigationHost {
  readonly history: LeafHistory;
  viewType: string;
  state: Record<string, unknown>;
  nextDocEpoch(): number;
  applyNavigationState(
    viewType: string,
    state: Record<string, unknown>,
    navigation: boolean,
  ): void;
  commitStateChange(): void;
}

function cleanState(state: Record<string, unknown>): Record<string, unknown> {
  delete state.history;
  delete state.historyIndex;
  return state;
}

/** Open a new view state on the leaf and record it as a history stop. */
export function navigateLeaf(
  host: LeafNavigationHost,
  target: { viewType: string; state: Record<string, unknown> },
): void {
  const state = cleanState(cloneStateRecord(target.state));
  state.docEpoch = host.nextDocEpoch();
  host.history.push(historyEntryFromState(target.viewType, state));
  host.applyNavigationState(target.viewType, state, true);
}

export function setLeafViewState(
  host: LeafNavigationHost,
  next: { type?: string; state?: Record<string, unknown> },
  options: { pushHistory?: boolean } = {},
): void {
  const nextType = next.type ?? host.viewType;
  const nextState =
    next.state !== undefined
      ? cloneStateRecord(next.state)
      : cloneStateRecord(host.state);
  if (options.pushHistory !== false) {
    navigateLeaf(host, { viewType: nextType, state: nextState });
    return;
  }
  cleanState(nextState);
  host.history.replaceCurrent(historyEntryFromState(nextType, nextState));
  host.applyNavigationState(nextType, nextState, false);
}

/** Move the history cursor to `index` and apply that stop cleanly. */
export function navigateLeafHistory(
  host: LeafNavigationHost,
  index: number,
): boolean {
  if (index < 0 || index >= host.history.length || index === host.history.index) {
    return false;
  }
  const entry: LeafHistoryEntry | undefined = host.history.goTo(index);
  if (!entry) return false;
  const state = stateFromHistoryEntry(entry);
  state.docEpoch = host.nextDocEpoch();
  host.applyNavigationState(entry.viewType, state, true);
  return true;
}

/** Repoint the leaf's path plus every history stop after a disk move. */
export function repointLeafPaths(
  host: LeafNavigationHost,
  moves: readonly PathMove[],
): boolean {
  const historyChanged = host.history.repoint(moves);
  const currentPath =
    typeof host.state.path === "string" && host.state.path.length > 0
      ? host.state.path
      : "";
  const nextPath = currentPath ? movedPath(currentPath, moves) : undefined;
  const pathChanged = nextPath !== undefined && nextPath !== currentPath;
  if (!historyChanged && !pathChanged) return false;
  if (pathChanged && nextPath) {
    host.state = { ...host.state, path: nextPath, title: label(nextPath) };
    host.history.replaceCurrent(
      historyEntryFromState(host.viewType, host.state),
    );
  }
  host.commitStateChange();
  return true;
}

export function pruneLeafHistory(
  host: LeafNavigationHost,
  deletedPaths: readonly string[],
): boolean {
  if (!host.history.prune(deletedPaths)) return false;
  host.commitStateChange();
  return true;
}
