import { ConvergingQueries } from "@workspace/utils";
import { useCallback, useEffect, useRef, useState } from "react";
import { useViewServices } from "../services/useViewServices";
import type { VaultDataFamily, ViewServices } from "../types/index";

export interface VaultQueryState<T> {
  data: T | null;
  error: Error | null;
  isLoading: boolean;
  /** Re-derive now (for mutations that bypass the host event). */
  refetch: () => void;
}

export interface VaultQueryOptions {
  /** Dock/view visibility. Disabled queries keep their data and do no IPC. */
  enabled?: boolean;
}

/**
 * The one way a view reads vault-derived state (ADR-107).
 *
 * Re-derives whenever the host reports the family stale, on mount, and when the
 * surface becomes visible again (the pull path that tolerates dropped events).
 * A bump that lands while a load is in flight produces exactly one trailing
 * reload via `ConvergingQueries`; the hook holds no cross-revision cache.
 */
export function useVaultQuery<T>(
  family: VaultDataFamily,
  key: string,
  load: () => Promise<T>,
  options: VaultQueryOptions = {},
): VaultQueryState<T> {
  let services: ViewServices | null = null;
  try {
    services = useViewServices();
  } catch {
    // Isolated unit tests mount views without a provider.
  }

  const [state, setState] = useState<Omit<VaultQueryState<T>, "refetch">>({
    data: null,
    error: null,
    isLoading: true,
  });
  const [bump, setBump] = useState(0);
  const refetch = useCallback(() => setBump((n) => n + 1), []);
  const { enabled = true } = options;
  const loadRef = useRef(load);
  loadRef.current = load;

  const onFamilyChanged = useCallback(
    (families: readonly VaultDataFamily[]) => {
      if (families.includes(family)) {
        setBump((n) => n + 1);
      }
    },
    [family],
  );

  useEffect(() => {
    if (!services?.onVaultDataChanged) return;
    return services.onVaultDataChanged(onFamilyChanged);
  }, [services, onFamilyChanged]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const queries = new ConvergingQueries({ maxRounds: 2 });
    setState((prev) => ({ ...prev, isLoading: true }));

    void queries
      .fetch({
        key,
        revision: () => services?.getVaultRevision?.(family) ?? bump,
        load: () => loadRef.current(),
        isCancelled: () => controller.signal.aborted,
      })
      .then((result) => {
        if (controller.signal.aborted || result === null) return;
        setState({ data: result.value, error: null, isLoading: false });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          data: null,
          error: error instanceof Error ? error : new Error(String(error)),
          isLoading: false,
        });
      });

    const refetchOnFocus = () => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") {
        return;
      }
      if (services?.syncVaultDataRevision) {
        // Pull the host revision first: it re-derives every family only when
        // an event was actually dropped, instead of on every tab switch.
        void services.syncVaultDataRevision();
      } else {
        setBump((n) => n + 1);
      }
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", refetchOnFocus);
    }
    return () => {
      controller.abort();
      queries.dispose();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", refetchOnFocus);
      }
    };
  }, [enabled, key, family, bump, services]);

  return { ...state, refetch };
}
