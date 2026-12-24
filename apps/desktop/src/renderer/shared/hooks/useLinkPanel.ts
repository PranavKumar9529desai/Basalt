/**
 * Shared core for the link panels (backlinks / outgoing): pin freeze on one
 * note, visibility-gated pull-on-visible rows, and the lazy
 * unlinked-mention scan. The two panels differ only in which metadata query
 * feeds the rows and which shape the mention rows carry, so both live here
 * behind one parameterized core instead of two drifting copies.
 */
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import {
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { createSeqGuard, type SeqGuard } from "@workspace/utils/pure";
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
  onDidChangeVisibility?: (listener: () => void) => unknown;
}

/** Structural slice of the `App` hub the link panels pull from. */
export interface PanelAppLike {
  endpoints: EndpointTables;
  events: VaultQueryEventsLike;
}

/** Endpoint-table reads behind the panels' pull verbs. */
export const panelQueries = {
  getBacklinks: (app: PanelAppLike, path: string) =>
    app.endpoints.queries
      .get_metadata_bundle({ path })
      .then(expectSuccess)
      .then((bundle) => bundle.backlinks),
  getUnlinkedMentions: (app: PanelAppLike, path: string) =>
    app.endpoints.queries.get_unlinked_mentions({ path }).then(expectSuccess),
  getOutgoingLinks: (app: PanelAppLike, path: string) =>
    app.endpoints.queries.get_outgoing_links({ path }).then(expectSuccess),
  getOutgoingUnlinkedMentions: (app: PanelAppLike, path: string) =>
    app.endpoints.queries
      .get_outgoing_unlinked_mentions({ path })
      .then(expectSuccess),
};

export interface LinkPanelCore<T> {
  /** Frozen rows while pinned, live rows otherwise. */
  rows: T[];
  loading: boolean;
  loadError: boolean;
  /** The note the panel currently shows — frozen path while pinned. */
  targetPath: string | null;
  visible: boolean;
  app: PanelAppLike | null;
  /** Bumps on every successful row pull; mention rescans key off it. */
  revision: number;
}

type FrozenRows<T> = {
  path: string | null;
  rows: T[];
};

export function useLinkPanelCore<T>(options: {
  leaf?: PanelLeafLike | null;
  app?: PanelAppLike | null;
  query: (app: PanelAppLike, path: string) => Promise<T[]>;
  emptyRows: T[];
}): LinkPanelCore<T> {
  const { leaf, app, query, emptyRows } = options;
  const pinned = leaf?.pinned ?? false;
  const isVisible = useLeafVisible(leaf ?? null);
  const activeNote = useActiveNote(isVisible);
  const resolvedApp = app ?? getAppRuntime()?.app ?? null;

  const livePath = useDeferredValue(activeNote?.path ?? null);

  // Freeze on one note while pinned (ADR-043). Once the freeze has captured
  // loaded rows, the live query stops entirely (`targetPath: null`): keeping
  // it running would fetch the live note and leak its loading/error state.
  // While a pin lands mid-pull, the query stays on the pin target until that
  // pull settles, then captures and stops.
  const [frozen, setFrozen] = useState<FrozenRows<T> | null>(null);
  const [awaitingCapture, setAwaitingCapture] = useState(false);
  const prevPinnedRef = useRef(false);
  const queryTarget: string | null = pinned
    ? frozen && !awaitingCapture
      ? null
      : frozen
        ? frozen.path
        : livePath
    : livePath;
  const rowQuery = useVisiblePathQuery<T[]>({
    targetPath: queryTarget,
    visible: isVisible,
    events: resolvedApp?.events,
    query: resolvedApp ? (path) => query(resolvedApp, path) : null,
    relevant: (batch) => batch.truncated || batch.needsLinkRefresh,
  });
  const liveRows = rowQuery.value ?? emptyRows;
  const liveLoaded = rowQuery.value !== null;

  useEffect(() => {
    if (pinned && !prevPinnedRef.current) {
      // No loaded rows for the pin target yet: capture again once the
      // in-flight pull lands instead of freezing the empty placeholder.
      setAwaitingCapture(!liveLoaded);
      setFrozen({ path: livePath, rows: liveRows });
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
      setFrozen({ path: frozen.path, rows: liveRows });
    }
    prevPinnedRef.current = pinned;
  }, [
    pinned,
    liveRows,
    livePath,
    liveLoaded,
    frozen,
    awaitingCapture,
    queryTarget,
  ]);

  const shownFrozen = pinned ? frozen : null;
  return {
    rows: shownFrozen?.rows ?? liveRows,
    // Status follows the note the panel actually shows, so a pinned panel
    // keeps its frozen rows while the live note loads or fails.
    loading: shownFrozen && !awaitingCapture ? false : rowQuery.loading,
    loadError: shownFrozen && !awaitingCapture ? false : rowQuery.loadError,
    targetPath: shownFrozen ? shownFrozen.path : livePath,
    visible: isVisible,
    app: resolvedApp,
    revision: rowQuery.revision,
  };
}

export interface UnlinkedMentionScan<T> {
  mentions: T[];
  setMentions: Dispatch<SetStateAction<T[]>>;
}

/**
 * Lazy unlinked-mention scan shared by both link panels: clears on target
 * change, fetches only while enabled (expanded + visible), re-runs after
 * each successful row pull (`revision`), drops out-of-order responses via
 * the shared seq guard, and empties on failure.
 */
export function useUnlinkedMentionScan<T>(options: {
  enabled: boolean;
  targetPath: string | null;
  revision: number;
  app: PanelAppLike | null;
  fetchMentions: (app: PanelAppLike, path: string) => Promise<T[]>;
  onError: (error: unknown) => void;
}): UnlinkedMentionScan<T> {
  const { enabled, targetPath, revision, app, fetchMentions, onError } =
    options;
  const [mentions, setMentions] = useState<T[]>([]);
  const guardRef = useRef<SeqGuard | null>(null);
  if (!guardRef.current) guardRef.current = createSeqGuard();
  const fetchRef = useRef(fetchMentions);
  fetchRef.current = fetchMentions;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    guardRef.current?.invalidate();
    setMentions([]);
  }, [targetPath]);

  useEffect(() => {
    if (!enabled || !app || !targetPath || targetPath.startsWith("view://")) {
      return;
    }
    const guard = guardRef.current!;
    const ticket = guard.next();
    fetchRef
      .current(app, targetPath)
      .then((fresh) => {
        if (guard.isCurrent(ticket)) setMentions(fresh);
      })
      .catch((error: unknown) => {
        onErrorRef.current(error);
        if (guard.isCurrent(ticket)) setMentions([]);
      });
    return () => {
      guard.invalidate();
    };
    // `revision` re-runs the scan after each fresh row pull (vault batches,
    // saves), so the mention list does not stay stale while expanded.
  }, [targetPath, enabled, app, revision]);

  return { mentions, setMentions };
}
