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

/**
 * Freeze the panel on one note while its dock tab is pinned (ADR-043). A
 * pin that lands while the live pull is still in flight captures once that
 * pull settles for the same note — freezing the loading placeholder would
 * pin an empty panel until unpin.
 */
function usePinnedBacklinks(
  pinned: boolean,
  live: BacklinkEntry[],
  livePath: string | null,
  liveLoaded: boolean,
): { path: string | null; backlinks: BacklinkEntry[] } | null {
  const [frozen, setFrozen] = useState<{
    path: string | null;
    backlinks: BacklinkEntry[];
  } | null>(null);
  const prevPinned = useRef(false);
  const awaitingPull = useRef(false);

  useEffect(() => {
    if (pinned && !prevPinned.current) {
      // No loaded rows for the pin target yet: capture again once the
      // in-flight pull lands instead of freezing the empty placeholder.
      awaitingPull.current = !liveLoaded;
      setFrozen({ path: livePath, backlinks: live });
    } else if (!pinned) {
      awaitingPull.current = false;
      setFrozen(null);
    } else if (
      awaitingPull.current &&
      liveLoaded &&
      livePath === frozen?.path
    ) {
      awaitingPull.current = false;
      setFrozen({ path: livePath, backlinks: live });
    }
    prevPinned.current = pinned;
  }, [pinned, live, livePath, liveLoaded, frozen]);

  return pinned ? frozen : null;
}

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
  const query = useVisiblePathQuery<BacklinkEntry[]>({
    targetPath: livePath,
    visible: isVisible,
    events: resolvedApp?.events,
    query: resolvedApp
      ? (path) => resolvedApp.metadata.getBacklinks<BacklinkEntry[]>(path)
      : null,
    relevant: (batch) => batch.truncated || batch.needsLinkRefresh,
  });
  const liveBacklinks = query.value ?? NO_BACKLINKS;

  const frozen = usePinnedBacklinks(
    pinned,
    liveBacklinks,
    livePath,
    query.value !== null,
  );
  const targetPath = frozen ? frozen.path : livePath;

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
  });

  return {
    backlinks: frozen?.backlinks ?? liveBacklinks,
    loading: query.loading,
    loadError: query.loadError,
    unlinkedMentions,
    unlinkedExpanded,
    toggleUnlinked: () => setUnlinkedExpanded((prev) => !prev),
    onLinkMention,
  };
}
