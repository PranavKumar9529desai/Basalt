import { useCallback, useEffect, useRef, useState } from "react";
import type {
  IndexingCompletePayload,
  IndexingProgressPayload,
} from "../types";

/**
 * Structural slice of `app.events` the indexing hook subscribes to
 * (ADR-0139). The host passes the hub bus in, so the feature imports no
 * `shared/` module.
 */
export interface IndexingEventsLike {
  on(
    topic: "vault:indexing-progress",
    listener: (payload: IndexingProgressPayload) => void,
  ): () => void;
  on(
    topic: "vault:indexing-complete",
    listener: (payload: IndexingCompletePayload) => void,
  ): () => void;
  on(topic: "vault:reset", listener: (payload: unknown) => void): () => void;
}

export interface UseIndexingProgressReturn {
  isIndexing: boolean;
  total: number;
  indexed: number;
  percentage: number;
  isComplete: boolean;
  dismiss: () => void;
}

interface IndexingSnapshot {
  isIndexing: boolean;
  isComplete: boolean;
  total: number;
  indexed: number;
  percentage: number;
}

const IDLE: IndexingSnapshot = {
  isIndexing: false,
  isComplete: false,
  total: 0,
  indexed: 0,
  percentage: 0,
};

const DISMISS_MS = 1500;

/**
 * Live indexing progress off the App hub event stream (ADR-0139): component
 * state fed by `vault:indexing-progress` / `vault:indexing-complete` /
 * `vault:reset` — no mirror store. Completion opens the index gate
 * (`isIndexing: false`) immediately; the toast window (`isComplete`) lingers
 * for the dismissal delay unless dismissed first.
 */
export function useIndexingProgress(
  events?: IndexingEventsLike | null,
): UseIndexingProgressReturn {
  const [state, setState] = useState<IndexingSnapshot>(IDLE);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelDismiss = useCallback(() => {
    if (dismissTimer.current !== null) {
      clearTimeout(dismissTimer.current);
      dismissTimer.current = null;
    }
  }, []);

  const scheduleDismiss = useCallback(() => {
    cancelDismiss();
    dismissTimer.current = setTimeout(() => {
      dismissTimer.current = null;
      setState((s) => ({ ...s, isIndexing: false, isComplete: false }));
    }, DISMISS_MS);
  }, [cancelDismiss]);

  useEffect(() => {
    if (!events) return;
    const offs = [
      events.on("vault:indexing-progress", (payload) => {
        if (payload.total <= 0) return;
        const isComplete =
          payload.indexed >= payload.total || payload.percentage >= 100;
        if (isComplete) scheduleDismiss();
        else cancelDismiss();
        setState({
          isIndexing: true,
          isComplete,
          total: payload.total,
          indexed: payload.indexed,
          percentage: payload.percentage,
        });
      }),
      events.on("vault:indexing-complete", (payload) => {
        scheduleDismiss();
        setState((s) => ({
          isIndexing: false,
          isComplete: true,
          percentage: 100,
          total: payload.total > 0 ? payload.total : s.total,
          indexed: payload.total > 0 ? payload.total : s.indexed,
        }));
      }),
      events.on("vault:reset", () => {
        cancelDismiss();
        setState(IDLE);
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [events, cancelDismiss, scheduleDismiss]);

  useEffect(() => cancelDismiss, [cancelDismiss]);

  const dismiss = useCallback(() => {
    cancelDismiss();
    setState((s) => ({ ...s, isIndexing: false, isComplete: false }));
  }, [cancelDismiss]);

  return { ...state, dismiss };
}
