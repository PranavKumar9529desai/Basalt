import { mountIndexingToast, type IndexingToastHandle } from "@workspace/ui/components/indexing-toast";
import type { VaultIndexingSnapshot } from "@workspace/app-api";

export interface IndexingSnapshotSource {
  readonly indexingSnapshot: VaultIndexingSnapshot;
  subscribeIndexing(listener: () => void): () => void;
}

const COMPLETE_LINGER_MS = 1500;

export interface IndexingProgressToastOptions {
  vault?: IndexingSnapshotSource | null;
  container?: HTMLElement;
}

export interface IndexingProgressToastHandle {
  update(next: Partial<IndexingProgressToastOptions>): void;
  destroy(): void;
}

/**
 * Native connected indexing progress toast (ADR-0151): subscribes directly to
 * the hub indexing snapshot, lingers completion briefly (keyed on settleEpoch),
 * and dismisses the current run until indexing resumes.
 */
export function mountIndexingProgressToast(
  initial: IndexingProgressToastOptions = {},
): IndexingProgressToastHandle {
  let vault: IndexingSnapshotSource | null | undefined = initial.vault;
  let container: HTMLElement | null = initial.container ?? null;
  let destroyed = false;
  let hidden = false;
  let completeVisible = false;
  let lingerTimer: ReturnType<typeof setTimeout> | null = null;
  let unsubscribe: (() => void) | null = null;
  let host: HTMLOutputElement | null = null;
  let toast: IndexingToastHandle | null = null;

  let previousSnapshot = {
    settleEpoch: 0,
    progressMissing: true,
    isIndexing: false,
  };
  let initialized = false;

  const snapshot = () =>
    vault?.indexingSnapshot ?? {
      isIndexing: false,
      progress: null,
      settleEpoch: 0,
    };

  const clearTimer = (): void => {
    if (lingerTimer !== null) {
      clearTimeout(lingerTimer);
      lingerTimer = null;
    }
  };

  const ensureToast = (): void => {
    if (host) return;
    host = document.createElement("output");
    toast = mountIndexingToast(host, {
      total: 0,
      indexed: 0,
      percentage: 0,
      isComplete: false,
      onDismiss: () => {
        hidden = true;
        render();
      },
    });
  };

  let render = (): void => {
    if (destroyed) return;
    const current = snapshot();
    const isComplete =
      !current.isIndexing && completeVisible && current.settleEpoch > 0;
    if (hidden || (!current.isIndexing && !isComplete)) {
      host?.remove();
      return;
    }
    ensureToast();
    const progress = current.progress;
    toast?.update({
      total: progress?.total ?? 0,
      indexed: progress?.indexed ?? 0,
      percentage: progress?.percentage ?? 0,
      isComplete,
    });
    const mountTarget = container ?? document.body;
    if (host && host.parentElement !== mountTarget) {
      mountTarget.appendChild(host);
    }
  };

  const applySnapshot = (): void => {
    if (destroyed) return;
    const current = snapshot();
    const progressMissing = current.progress === null;
    if (!initialized) {
      initialized = true;
      hidden = false;
      clearTimer();
      if (current.settleEpoch > 0 && !progressMissing) {
        completeVisible = true;
        lingerTimer = setTimeout(() => {
          lingerTimer = null;
          completeVisible = false;
          render();
        }, COMPLETE_LINGER_MS);
      } else {
        completeVisible = false;
      }
      hidden = false;
    } else {
      if (
        current.settleEpoch !== previousSnapshot.settleEpoch ||
        progressMissing !== previousSnapshot.progressMissing
      ) {
        clearTimer();
        hidden = false;
        if (current.settleEpoch > 0 && !progressMissing) {
          completeVisible = true;
          lingerTimer = setTimeout(() => {
            lingerTimer = null;
            completeVisible = false;
            render();
          }, COMPLETE_LINGER_MS);
        } else {
          completeVisible = false;
        }
      }
      if (current.isIndexing && !previousSnapshot.isIndexing) {
        hidden = false;
      } else if (current.isIndexing) {
        hidden = false;
      }
    }
    previousSnapshot = {
      settleEpoch: current.settleEpoch,
      progressMissing,
      isIndexing: current.isIndexing,
    };
    render();
  };

  const subscribe = (): void => {
    unsubscribe?.();
    unsubscribe = vault?.subscribeIndexing(applySnapshot) ?? null;
  };

  subscribe();
  applySnapshot();

  return {
    update(next) {
      if (destroyed) return;
      if (next.container !== undefined) container = next.container;
      if (next.vault !== undefined && next.vault !== vault) {
        vault = next.vault;
        subscribe();
        applySnapshot();
        return;
      }
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimer();
      unsubscribe?.();
      unsubscribe = null;
      toast?.destroy();
      toast = null;
      host?.remove();
      host = null;
    },
  };
}
