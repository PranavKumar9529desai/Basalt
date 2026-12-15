/**
 * Backlink panel data — the cross-feature orchestration behind the Backlinks
 * dock view.
 *
 * Lives in `shared/` (not `app-shell/`) because it couples three features:
 * the tabs layout (is this panel actually on screen?), the active note, and
 * the backlink queries. The shell view stays a thin renderer.
 *
 * Pull-on-visible-view (ADR-0139): rows are pulled from `app.metadata` only
 * while the hosting leaf is visible; vault invalidations while hidden mark
 * the panel stale and fetch nothing (`useVisiblePathQuery`).
 */
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { useActiveNote } from "./useActiveNote";
import { useLeafVisible } from "./useLeafVisible";
import {
  useVisiblePathQuery,
  type VaultQueryEventsLike,
} from "./useVisiblePathQuery";

/** Structural slice of a workspace leaf the panel reads (ADR-0139 §2.2). */
export interface PanelLeafLike {
  pinned: boolean;
  isVisible(): boolean;
  isInSidedock(): boolean;
  containerEl?: HTMLElement;
  onDidChange?: (listener: () => void) => unknown;
}

/** Structural slice of the `App` hub the link panels pull from. */
export interface PanelAppLike {
  metadata: {
    getBacklinks<T = unknown>(path: string): Promise<T>;
    getUnlinkedMentions<T = unknown>(path: string): Promise<T>;
    getOutgoingLinks<T = unknown>(path: string): Promise<T>;
    getOutgoingUnlinkedMentions<T = unknown>(path: string): Promise<T>;
  };
  events: VaultQueryEventsLike;
}

import type { BacklinkEntry, BacklinkMention } from "../../features/vault";
import { useVaultTreeStore } from "../../features/vault";
import { useBacklinkMentions } from "./useBacklinkMentions";
import { openNote } from "../actions/workspaceActions";

const NO_BACKLINKS: BacklinkEntry[] = [];

type FrozenBacklinks = {
  path: string | null;
  backlinks: BacklinkEntry[];
};

export interface BacklinkPanel {
  backlinks: BacklinkEntry[];
  loading: boolean;
  loadError: boolean;
  unlinkedMentions: BacklinkEntry[];
  unlinkedExpanded: boolean;
  toggleUnlinked: () => void;
  onLinkMention: (path: string, mention: BacklinkMention) => Promise<boolean>;
}

export function useBacklinkPanel(
  leaf?: PanelLeafLike | null,
  app?: PanelAppLike | null,
): BacklinkPanel {
  const treeNodes = useVaultTreeStore((s) => s.treeNodes);
  const pinned = leaf?.pinned ?? false;
  const isVisible = useLeafVisible(leaf ?? null);
  const activeNote = useActiveNote(isVisible);
  const resolvedApp = app ?? getAppRuntime()?.app ?? null;

  const livePath = useDeferredValue(activeNote?.path ?? null);

  // Freeze on one note while pinned (ADR-043). Once the freeze has captured
  // loaded rows, the live query stops entirely (`targetPath: null`): a
  // keeping it running would fetch the
  // live note and leak its loading/error state. While a pin lands mid-pull, the query stays on the
  // pin target until that pull settles, then captures and stops.
  const [frozen, setFrozen] = useState<FrozenBacklinks | null>(null);
  const [awaitingCapture, setAwaitingCapture] = useState(false);
  const prevPinnedRef = useRef(false);
  const queryTarget: string | null = pinned
    ? frozen && !awaitingCapture
      ? null
      : frozen
        ? frozen.path
        : livePath
    : livePath;
  const query = useVisiblePathQuery<BacklinkEntry[]>({
    targetPath: queryTarget,
    visible: isVisible,
    events: resolvedApp?.events,
    query: resolvedApp
      ? (path) => resolvedApp.metadata.getBacklinks<BacklinkEntry[]>(path)
      : null,
    relevant: (batch) => batch.truncated || batch.needsLinkRefresh,
  });
  const liveBacklinks = query.value ?? NO_BACKLINKS;
  const liveLoaded = query.value !== null;

  useEffect(() => {
    if (pinned && !prevPinnedRef.current) {
      // No loaded rows for the pin target yet: capture again once the
      // in-flight pull lands instead of freezing the empty placeholder.
      setAwaitingCapture(!liveLoaded);
      setFrozen({ path: livePath, backlinks: liveBacklinks });
    } else if (!pinned) {
      setAwaitingCapture(false);
      setFrozen(null);
    } else if (
      awaitingCapture &&
      liveLoaded &&
      frozen &&
      queryTarget === frozen.path
    ) {
      setAwaitingCapture(false);
      setFrozen({ path: frozen.path, backlinks: liveBacklinks });
    }
    prevPinnedRef.current = pinned;
  }, [
    pinned,
    liveBacklinks,
    livePath,
    liveLoaded,
    frozen,
    awaitingCapture,
    queryTarget,
  ]);

  const shownFrozen = pinned ? frozen : null;
  const targetPath = shownFrozen ? shownFrozen.path : livePath;

  const [unlinkedExpanded, setUnlinkedExpanded] = useState(false);
  useEffect(() => {
    setUnlinkedExpanded(false);
  }, [targetPath]);

  const { unlinkedMentions, onLinkMention } = useBacklinkMentions({
    targetPath,
    treeNodes,
    openNote,
    app: resolvedApp,
    enabled: isVisible && unlinkedExpanded,
    // Key the mention scan off the backlinks pull revision, mirroring the
    // outgoing panel: vault batches/saves that refresh rows also refresh
    // the expanded unlinked-mentions list instead of leaving it stale.
    revision: query.revision,
  });

  return {
    backlinks: shownFrozen?.backlinks ?? liveBacklinks,
    loading: shownFrozen && !awaitingCapture ? false : query.loading,
    loadError: shownFrozen && !awaitingCapture ? false : query.loadError,
    unlinkedMentions,
    unlinkedExpanded,
    toggleUnlinked: () => setUnlinkedExpanded((prev) => !prev),
    onLinkMention,
  };
}
