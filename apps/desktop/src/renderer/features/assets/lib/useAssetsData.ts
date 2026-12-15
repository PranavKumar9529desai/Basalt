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
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AssetInfo,
  AssetsAppLike,
  AssetsLeafLike,
  AuditReport,
} from "../types";
import { toAssetInfo } from "./assetIPC";
import { useVisibleLeaf } from "./useVisibleLeaf";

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

export interface AssetsDataResult {
  assets: AssetInfo[];
  auditReport: AuditReport | null;
  loading: boolean;
  visible: boolean;
  /** Force a pull now (no-op while hidden: the reveal pulls instead). */
  refresh: () => void;
}

type AssetRows = Parameters<typeof toAssetInfo>[0][];

interface WireAuditReport {
  orphan_count: number;
  duplicate_count: number;
  assets: AssetRows;
}

/**
 * Pull-on-visible-view for the assets list + audit (ADR-0139): rows and the
 * audit pull through the direct transport (wire rows mapped by the feature).
 * Vault invalidations while hidden only mark the data stale — zero
 * fetches — and the reveal performs a single pull.
 */
export function useAssetsData(
  app: AssetsAppLike | null | undefined,
  leaf?: AssetsLeafLike | null,
  transport?: DirectTransport,
): AssetsDataResult {
  const visible = useVisibleLeaf(leaf);
  const [assets, setAssets] = useState<AssetInfo[]>([]);
  const [auditReport, setAuditReport] = useState<AuditReport | null>(null);
  const [loading, setLoading] = useState(false);

  const transportRef = useRef(transport);
  transportRef.current = transport;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const staleRef = useRef(true);
  const inFlightRef = useRef(false);
  const pendingRef = useRef(false);
  const epochRef = useRef(0);

  const pullRef = useRef<() => void>(() => {});
  const pull = useCallback((): void => {
    if (!visibleRef.current) {
      staleRef.current = true;
      return;
    }
    if (inFlightRef.current) {
      pendingRef.current = true;
      return;
    }
    const epoch = epochRef.current;
    inFlightRef.current = true;
    setLoading(true);
    const activeTransport = resolveTransport(transportRef.current);
    const assetsPull = activeTransport
      .send<AssetRows>("get_assets")
      .then((outcome) => {
        if (!outcome.ok) {
          throw new Error(
            `get_assets failed (${outcome.error.code}): ${outcome.error.message}`,
          );
        }
        return outcome.value.map(toAssetInfo);
      });
    const auditPull = activeTransport
      .send<WireAuditReport>("get_asset_audit")
      .then((outcome) => {
        if (!outcome.ok) {
          throw new Error(
            `get_asset_audit failed (${outcome.error.code}): ${outcome.error.message}`,
          );
        }
        return {
          ...outcome.value,
          assets: outcome.value.assets.map(toAssetInfo),
        };
      });
    Promise.all([assetsPull, auditPull])
      .then(([nextAssets, nextAudit]) => {
        if (epoch !== epochRef.current) return;
        staleRef.current = pendingRef.current;
        setAssets(nextAssets);
        setAuditReport(nextAudit);
      })
      .catch((error: unknown) => {
        console.error("[assets] refresh failed:", error);
      })
      .finally(() => {
        // Epoch guard: does not clear a newer pull's in-flight flag or loading
        // state when an older fetch settles late.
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
      if (hard) {
        setAssets([]);
        setAuditReport(null);
        setLoading(false);
      }
      pull();
    };
    const offs = [
      app.events.on("vault:changed", (batch) => {
        if (batch.truncated || batch.needsAssetsRefresh) markStale(false);
      }),
      app.events.on("vault:reset", () => markStale(true)),
      app.events.on("vault:revalidated", () => markStale(false)),
      app.events.on("vault:indexing-complete", () => markStale(false)),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [app, pull]);

  // Mount / reveal pull: one read when becoming visible stale or not yet
  // loaded (staleRef starts true).
  useEffect(() => {
    if (visible && staleRef.current) {
      staleRef.current = false;
      pull();
    }
  }, [visible, pull]);

  const refresh = useCallback(() => {
    if (!visibleRef.current) {
      staleRef.current = true;
      return;
    }
    staleRef.current = false;
    pull();
  }, [pull]);

  return { assets, auditReport, loading, visible, refresh };
}
