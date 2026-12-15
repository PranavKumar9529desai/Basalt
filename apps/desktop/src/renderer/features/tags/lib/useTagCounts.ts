import {
  createDirectTransport,
  queries,
  type DirectPortLike,
  type DirectTransport,
  type SendOutcome,
} from "@workspace/platform";
import {
  answerDirectRequest,
  type DirectCoreSurface,
} from "@workspace/platform/direct-wire";
import { RunOnceScheduler } from "@workspace/utils";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TagCountsAppLike, TagCountsLeafLike, TagEntry } from "../types";
import { useVisibleLeaf } from "./useVisibleLeaf";

const RELOAD_DEBOUNCE_MS = 100;

const queryEndpoints = queries as unknown as Record<
  string,
  | ((args?: Record<string, unknown>) => Promise<SendOutcome<unknown>>)
  | undefined
>;

function mapFailureCode(code: string): string {
  switch (code) {
    case "unknown_endpoint":
    case "bulk_on_host_router":
      return "unknown_command";
    case "request_failed":
      return "internal";
    default:
      return code;
  }
}

const querySurface: DirectCoreSurface = {
  invokeCoded: async (command, args) => {
    const endpoint = queryEndpoints[command];
    if (!endpoint) {
      return {
        ok: false,
        error: { code: "unknown_command", message: command },
      };
    }
    const outcome = await endpoint(args);
    return outcome.ok
      ? { ok: true, value: outcome.value }
      : {
          ok: false,
          error: {
            code: mapFailureCode(outcome.error.code),
            message: outcome.error.message,
          },
        };
  },
  invokeBinary: async () => {
    throw new Error("binary commands unavailable on the query-table port");
  },
  invokeBytesCoded: async () => ({
    ok: false,
    error: {
      code: "unknown_command",
      message: "byte commands unavailable on the query-table port",
    },
  }),
};

/** In-process port answering direct frames from the platform query table. */
class QueryTablePort implements DirectPortLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  postMessage(data: Uint8Array): void {
    void answerDirectRequest(data, querySurface).then((frame) => {
      this.onmessage?.({ data: frame });
    });
  }

  start(): void {}
}

let defaultTransport: DirectTransport | undefined;

function resolveTransport(transport?: DirectTransport): DirectTransport {
  defaultTransport ??= createDirectTransport({ port: new QueryTablePort() });
  return transport ?? defaultTransport;
}

export interface TagCountsResult {
  counts: TagEntry[] | null;
  loading: boolean;
  /** The displayed counts predate a change batch and no pull has run yet. */
  stale: boolean;
  error: string | null;
  /** Bumps on every successful pull; dependent reads key off it. */
  revision: number;
  visible: boolean;
  /** Force a pull now (no-op while hidden: the reveal pulls instead). */
  refresh: () => void;
}

/**
 * Pull-on-visible-view for `get_tag_counts` (ADR-0139): pulls through the
 * direct transport on mount while visible and on targeted `app.events`
 * invalidations (typed links/structure batches, link-refresh or
 * structural/truncated `vault:changed` batches, generation changes,
 * reset, revalidated, indexing-complete). A structural batch also stales
 * the counts because it can change the untagged hygiene number without
 * touching any tag. While the leaf is hidden those events only set
 * `stale` — zero fetches — and the reveal performs a single pull.
 * Event-triggered pulls debounce 100 ms like the deleted mirror store;
 * mount/reveal pulls run immediately.
 */
export function useTagCounts(
  app: TagCountsAppLike | null | undefined,
  leaf?: TagCountsLeafLike | null,
  transport?: DirectTransport,
): TagCountsResult {
  const visible = useVisibleLeaf(leaf);
  const [counts, setCounts] = useState<TagEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const appRef = useRef(app);
  appRef.current = app;
  const transportRef = useRef(transport);
  transportRef.current = transport;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const staleRef = useRef(false);
  const inFlightRef = useRef(false);
  const pendingRef = useRef(false);
  const generationRef = useRef<number | null>(null);
  const epochRef = useRef(0);

  const pullRef = useRef<() => void>(() => {});
  const pull = useCallback((): void => {
    const currentApp = appRef.current;
    if (!currentApp || !visibleRef.current) return;
    if (inFlightRef.current) {
      pendingRef.current = true;
      return;
    }
    const epoch = epochRef.current;
    inFlightRef.current = true;
    setLoading(true);
    resolveTransport(transportRef.current)
      .send<TagEntry[]>("get_tag_counts")
      .then((outcome) => {
        if (!outcome.ok) {
          throw new Error(
            `get_tag_counts failed (${outcome.error.code}): ${outcome.error.message}`,
          );
        }
        return outcome.value;
      })
      .then((rows) => {
        if (epoch !== epochRef.current) return;
        setCounts(rows);
        setError(null);
        staleRef.current = pendingRef.current;
        setStale(pendingRef.current);
        setRevision((n) => n + 1);
      })
      .catch((pullError: unknown) => {
        console.error("[tags] get_tag_counts failed:", pullError);
        if (epoch === epochRef.current) setError("Could not load tags.");
      })
      .finally(() => {
        // Epoch guard: a hard invalidation may already have started a newer
        // pull — an older fetch settling does not clear its in-flight flag
        // or flip its loading state.
        if (epoch === epochRef.current) {
          inFlightRef.current = false;
          setLoading(false);
        }
        if (pendingRef.current && epoch === epochRef.current) {
          pendingRef.current = false;
          pullRef.current();
        }
      });
  }, []);

  useEffect(() => {
    pullRef.current = pull;
  }, [pull]);

  const schedulerRef = useRef<RunOnceScheduler | null>(null);
  if (!schedulerRef.current) {
    schedulerRef.current = new RunOnceScheduler(pull, RELOAD_DEBOUNCE_MS);
  }

  // Invalidation subscription. Hidden: stale flag only, zero fetches.
  useEffect(() => {
    if (!app) return;
    const markStale = (hard: boolean) => {
      if (hard) {
        epochRef.current += 1;
        inFlightRef.current = false;
        pendingRef.current = false;
      }
      staleRef.current = true;
      // Hidden: ref-only staleness, zero setState and zero fetches. Bump the
      // epoch so an in-flight pull started before hiding cannot clear staleRef
      // when it settles.
      if (!visibleRef.current) {
        epochRef.current += 1;
        inFlightRef.current = false;
        pendingRef.current = false;
        return;
      }
      if (hard) setCounts(null);
      setStale(true);
      schedulerRef.current?.schedule();
    };
    const offs = [
      app.events.on("vault:changed", (batch) => {
        const generationChanged =
          generationRef.current !== null &&
          batch.generation !== generationRef.current;
        generationRef.current = batch.generation;
        if (generationChanged) markStale(true);
        else if (
          batch.truncated ||
          batch.needsLinkRefresh ||
          batch.needsTreeRefresh
        )
          markStale(false);
      }),
      // Typed ingress sub-events (ADR-0140 decision 7): the same batch also
      // arrives as `vault:changed` above, and the debounced scheduler
      // coalesces the duplicate invalidations into one pull.
      app.events.on("vault:links-changed", () => markStale(false)),
      app.events.on("vault:structure-changed", () => markStale(false)),
      app.events.on("vault:reset", () => {
        generationRef.current = null;
        markStale(true);
      }),
      app.events.on("vault:revalidated", () => markStale(false)),
      app.events.on("vault:indexing-complete", () => markStale(false)),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [app]);

  // Cancel any debounced pull on unmount.
  useEffect(() => () => schedulerRef.current?.cancel(), []);

  // Mount / reveal pull: exactly one read when becoming visible stale (or
  // not yet loaded); a fresh view while visible does not refetch per render.
  const loadedRef = useRef(false);
  useEffect(() => {
    if (!visible || !app) return;
    if (!loadedRef.current || staleRef.current) {
      loadedRef.current = true;
      staleRef.current = false;
      setStale(false);
      pull();
    }
  }, [visible, app, pull]);

  const refresh = useCallback(() => {
    if (!visibleRef.current) {
      staleRef.current = true;
      return;
    }
    staleRef.current = false;
    setStale(false);
    pull();
  }, [pull]);

  return { counts, loading, stale, error, revision, visible, refresh };
}
