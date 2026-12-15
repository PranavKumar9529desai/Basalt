import { useEffect, useRef, useState } from "react";
import { createSeqGuard, type SeqGuard } from "./useDebouncedQuery";
import type {
  IndexingCompletePayload,
  VaultChangeBatchView,
  VaultResetPayload,
  VaultRevalidatedPayload,
} from "../app/types";

/** Structural slice of `app.events` the pull subscription needs. Per-topic
 *  overloads mirror `EventBus.on` instantiation. */
export interface VaultQueryEventsLike {
  on(
    topic: "vault:changed",
    listener: (batch: VaultChangeBatchView) => void,
  ): () => void;
  on(
    topic: "vault:reset",
    listener: (payload: VaultResetPayload) => void,
  ): () => void;
  on(
    topic: "vault:revalidated",
    listener: (payload: VaultRevalidatedPayload) => void,
  ): () => void;
  on(
    topic: "vault:indexing-complete",
    listener: (payload: IndexingCompletePayload) => void,
  ): () => void;
}

export interface VisiblePathQueryOptions<T> {
  /** Note whose derived rows are shown; null pulls nothing. */
  targetPath: string | null;
  /** Current leaf visibility — hidden views skip fetching. */
  visible: boolean;
  events: VaultQueryEventsLike | null | undefined;
  /** One pull against `app.metadata`; null disables pulling. */
  query: ((path: string) => Promise<T>) | null;
  /** Whether a `vault:changed` batch can stale this query's rows. */
  relevant: (batch: VaultChangeBatchView) => boolean;
}

export interface VisiblePathQueryResult<T> {
  /** Loaded rows for `targetPath`, or null (not loaded / failed). */
  value: T | null;
  loading: boolean;
  loadError: boolean;
  /** Bumps on every successful pull; rescan triggers key off it. */
  revision: number;
}

/**
 * Pull-on-visible-view for one path-keyed vault derivation (ADR-0139):
 * fetches `targetPath` while the hosting leaf is visible, marks itself
 * stale on relevant `app.events` invalidations, and performs zero fetches
 * while hidden — the next reveal performs a single pull. Invalidation
 * epochs dedupe attempts, so a burst of batches coalesces into one pull
 * per visibility window and a failed pull stays failed until the next
 * path change or invalidation.
 */
export function useVisiblePathQuery<T>({
  targetPath,
  visible,
  events,
  query,
  relevant,
}: VisiblePathQueryOptions<T>): VisiblePathQueryResult<T> {
  const [cache, setCache] = useState<{ path: string; value: T } | null>(null);
  const [status, setStatus] = useState<{
    path: string | null;
    loading: boolean;
    failed: boolean;
  }>({ path: null, loading: false, failed: false });
  const [staleEpoch, setStaleEpoch] = useState(0);
  const [revision, setRevision] = useState(0);

  const queryRef = useRef(query);
  queryRef.current = query;
  const relevantRef = useRef(relevant);
  relevantRef.current = relevant;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const staleRef = useRef(false);
  const epochRef = useRef(0);
  const pullGuardRef = useRef<SeqGuard | null>(null);
  if (!pullGuardRef.current) pullGuardRef.current = createSeqGuard();
  const attemptRef = useRef<string | null>(null);
  const generationRef = useRef<number | null>(null);

  // Invalidation subscription: events only advance the stale epoch (and, on
  // reset/generation change, drop the held rows). The pull effect below is
  // the sole fetcher, and it is visibility-gated. While hidden, events
  // touch refs only — ZERO setState calls — so a collapsed dock does not
  // re-render; the reveal pull keys off the bumped epoch instead.
  useEffect(() => {
    if (!events) return;
    const invalidate = (hard: boolean) => {
      if (hard) {
        epochRef.current += 1;
        pullGuardRef.current?.invalidate();
        attemptRef.current = null;
      }
      staleRef.current = true;
      if (!visibleRef.current) {
        // Ref-only staleness: cancel any in-flight attempt's claim so the
        // reveal performs exactly one fresh pull.
        epochRef.current += 1;
        pullGuardRef.current?.invalidate();
        attemptRef.current = null;
        return;
      }
      if (hard) {
        setCache(null);
        setStatus((s) => ({ path: s.path, loading: false, failed: false }));
      }
      setStaleEpoch((n) => n + 1);
    };
    const offs = [
      events.on("vault:changed", (batch) => {
        const generationChanged =
          generationRef.current !== null &&
          batch.generation !== generationRef.current;
        generationRef.current = batch.generation;
        if (generationChanged) invalidate(true);
        else if (relevantRef.current(batch)) invalidate(false);
      }),
      events.on("vault:reset", () => {
        generationRef.current = null;
        invalidate(true);
      }),
      events.on("vault:revalidated", () => invalidate(false)),
      events.on("vault:indexing-complete", () => invalidate(false)),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [events]);

  useEffect(() => {
    if (!visible || !targetPath || targetPath.startsWith("view://")) return;
    const runQuery = queryRef.current;
    if (!runQuery) return;
    const key = `${epochRef.current}:${targetPath}:${staleEpoch}`;
    if (attemptRef.current === key) return;
    attemptRef.current = key;
    staleRef.current = false;
    const guard = pullGuardRef.current!;
    const seq = guard.next();
    const epoch = epochRef.current;
    setStatus({ path: targetPath, loading: true, failed: false });
    runQuery(targetPath).then(
      (value) => {
        if (!guard.isCurrent(seq) || epoch !== epochRef.current) return;
        setCache({ path: targetPath, value });
        setStatus({ path: targetPath, loading: false, failed: false });
        setRevision((n) => n + 1);
      },
      (error: unknown) => {
        console.error(
          `[useVisiblePathQuery] pull failed for ${targetPath}:`,
          error,
        );
        if (!guard.isCurrent(seq) || epoch !== epochRef.current) return;
        setStatus({ path: targetPath, loading: false, failed: true });
      },
    );
  }, [targetPath, visible, staleEpoch]);

  const ownCache = cache && cache.path === targetPath ? cache.value : null;
  return {
    value: ownCache,
    loading: status.path === targetPath && status.loading,
    loadError: status.path === targetPath && status.failed,
    revision,
  };
}
