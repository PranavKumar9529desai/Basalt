import {
  getDirectTransport,
  type DirectTransport,
} from "@workspace/platform";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AssetInfo,
  AssetsAppLike,
  AssetsLeafLike,
  AuditReport,
} from "../types";
import { toAssetInfo } from "./assetIPC";
import { useVisibleLeaf } from "./useVisibleLeaf";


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
    const activeTransport = (transportRef.current ?? getDirectTransport());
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
      // Ingress already gates this event on `needsAssetsRefresh`/truncated
      // (eventIngress), so no batch re-check belongs here.
      app.events.on("vault:assets-changed", () => markStale(false)),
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
