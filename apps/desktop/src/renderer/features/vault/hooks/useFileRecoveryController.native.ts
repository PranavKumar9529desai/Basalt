import {
  expectSuccess,
  suggestFiles,
  type EndpointTables,
} from "@workspace/platform";
import {
  errorMessage,
  mergeRecoveryFiles,
  olderVersion,
} from "../lib/recovery";
import type {
  RecoveryDiff,
  RecoveryDiffState,
  RecoveryListStatus,
  RecoveryPreview,
  RecoveryVersion,
} from "../types";

const FILE_LIMIT = 10_000;

export interface FileRecoveryState {
  files: string[];
  filesStatus: RecoveryListStatus;
  filesError: string | null;
  query: string;
  selectedPath: string;
  versions: RecoveryVersion[];
  versionsStatus: RecoveryListStatus;
  selectedTimestamp: string | null;
  preview: RecoveryPreview;
  showDiff: boolean;
  diff: RecoveryDiffState;
  isRestoring: boolean;
  restoreError: string | null;
}

export interface FileRecoveryControllerOptions {
  getEndpoints: () => EndpointTables;
}

export interface FileRecoveryController {
  getState(): FileRecoveryState;
  subscribe(listener: () => void): () => void;
  setOpen(open: boolean, initialPath?: string | null): void;
  setQuery(value: string): void;
  setSelectedPath(path: string): void;
  retryFiles(): void;
  selectVersion(timestamp: string): void;
  reloadPreview(): void;
  setShowDiff(value: boolean): void;
  reloadTimeline(): void;
  restoreSelected(): Promise<boolean>;
  destroy(): void;
}

function initialState(): FileRecoveryState {
  return {
    files: [],
    filesStatus: "idle",
    filesError: null,
    query: "",
    selectedPath: "",
    versions: [],
    versionsStatus: "idle",
    selectedTimestamp: null,
    preview: { status: "idle" },
    showDiff: false,
    diff: { status: "idle" },
    isRestoring: false,
    restoreError: null,
  };
}

async function queryVault(
  endpoints: EndpointTables,
  query: string,
): Promise<string[]> {
  const suggestions = await suggestFiles(endpoints, {
    query,
    mode: "open",
    limit: FILE_LIMIT,
  });
  return suggestions.map((suggestion) => suggestion.path);
}

/**
 * Native file-recovery state controller (ADR-0151): file search, timeline,
 * preview/diff, and restore flow without React. Shared by the native recovery
 * modal and the thin React hook adapter.
 */
export function createFileRecoveryController(
  options: FileRecoveryControllerOptions,
): FileRecoveryController {
  const endpoints = () => options.getEndpoints();
  let state = initialState();
  const listeners = new Set<() => void>();
  let destroyed = false;
  let initialized = false;
  let open = false;
  let initialPath: string | null | undefined;
  let filesSeq = 0;
  let recoveryListPromise: Promise<string[]> = Promise.resolve([]);
  let timelineSeq = 0;
  let previewSeq = 0;
  let diffSeq = 0;

  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const patch = (next: Partial<FileRecoveryState>): void => {
    state = { ...state, ...next };
    emit();
  };

  const selectedVersion = (): RecoveryVersion | null =>
    state.versions.find(
      (version) => version.timestamp === state.selectedTimestamp,
    ) ?? null;

  const previousVersion = (): RecoveryVersion | null =>
    olderVersion(state.versions, state.selectedTimestamp);

  const syncDiff = (): void => {
    if (
      !open ||
      !state.showDiff ||
      !state.selectedPath ||
      !state.selectedTimestamp
    ) {
      diffSeq += 1;
      patch({ diff: { status: "idle" } });
      return;
    }
    const current = ++diffSeq;
    const path = state.selectedPath;
    const newer = state.selectedTimestamp;
    const older = previousVersion()?.timestamp ?? null;
    patch({ diff: { status: "loading" } });
    void endpoints().queries
      .diff_recovery_versions({
        path,
        older_timestamp: older,
        newer_timestamp: newer,
      })
      .then(expectSuccess)
      .then((result) => {
        if (current !== diffSeq || destroyed) return;
        patch({
          diff: {
            status: "ready",
            diff: result as unknown as RecoveryDiff,
          },
        });
      })
      .catch((caught: unknown) => {
        if (current !== diffSeq || destroyed) return;
        patch({ diff: { status: "error", message: errorMessage(caught) } });
      });
  };

  const loadPreview = (): void => {
    if (!open) {
      previewSeq += 1;
      patch({ preview: { status: "idle" } });
      return;
    }
    if (!state.selectedPath || !state.selectedTimestamp) {
      previewSeq += 1;
      patch({ preview: { status: "idle" } });
      return;
    }
    const current = ++previewSeq;
    const path = state.selectedPath;
    const timestamp = state.selectedTimestamp;
    patch({ preview: { status: "loading" } });
    void endpoints().queries
      .get_recovery_version({ path, timestamp })
      .then(expectSuccess)
      .then((content) => {
        if (current !== previewSeq || destroyed) return;
        if (content === null) patch({ preview: { status: "missing" } });
        else if (content === "") patch({ preview: { status: "empty" } });
        else patch({ preview: { status: "ready", content } });
      })
      .catch((caught: unknown) => {
        if (current !== previewSeq || destroyed) return;
        patch({
          preview: { status: "error", message: errorMessage(caught) },
        });
      });
  };

  const loadTimeline = (path: string): void => {
    const current = ++timelineSeq;
    previewSeq += 1;
    diffSeq += 1;
    patch({
      versions: [],
      versionsStatus: path ? "loading" : "idle",
      selectedTimestamp: null,
      preview: { status: "idle" },
      diff: { status: "idle" },
    });
    if (!path) return;
    void endpoints().queries
      .list_recovery_versions({ path })
      .then(expectSuccess)
      .then((list) => {
        if (current !== timelineSeq || destroyed) return;
        const versions: RecoveryVersion[] = list.map((version) => ({
          ...version,
          reason: version.reason as RecoveryVersion["reason"],
        }));
        patch({
          versions,
          selectedTimestamp: versions[0]?.timestamp ?? null,
          versionsStatus: "ready",
        });
        loadPreview();
        syncDiff();
      })
      .catch((caught: unknown) => {
        if (current !== timelineSeq || destroyed) return;
        patch({
          versionsStatus: "error",
          versions: [],
          selectedTimestamp: null,
        });
        void caught;
      });
  };

  const startFilesLoad = (nextInitialPath: string): void => {
    const current = ++filesSeq;
    timelineSeq += 1;
    previewSeq += 1;
    diffSeq += 1;
    const queries = endpoints().queries;
    patch({
      filesStatus: "loading",
      filesError: null,
      query: "",
      selectedPath: nextInitialPath,
      versions: [],
      versionsStatus: nextInitialPath ? "loading" : "idle",
      selectedTimestamp: null,
      preview: { status: "idle" },
      diff: { status: "idle" },
      restoreError: null,
    });
    const flushAndList = Promise.allSettled([
      queries.flush_recovery_snapshots().then(expectSuccess),
      queries.purge_expired_versions().then(expectSuccess),
    ]).then(() =>
      queries
        .list_recovery_files()
        .then(expectSuccess)
        .then((listed) => (Array.isArray(listed) ? listed : []))
        .catch(() => [] as string[]),
    );
    recoveryListPromise = flushAndList;
    void Promise.all([queryVault(endpoints(), ""), flushAndList])
      .then(([suggested, listed]) => {
        if (current !== filesSeq || destroyed) return;
        patch({
          files: mergeRecoveryFiles(suggested, listed, ""),
          filesStatus: "ready",
        });
      })
      .catch((caught: unknown) => {
        if (current !== filesSeq || destroyed) return;
        patch({
          filesStatus: "error",
          filesError: errorMessage(caught),
        });
      });
    if (nextInitialPath) {
      loadTimeline(nextInitialPath);
    }
  };

  const controller: FileRecoveryController = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setOpen(nextOpen, nextInitialPath) {
      if (destroyed) return;
      if (initialized && nextOpen === open && nextInitialPath === initialPath) {
        return;
      }
      initialized = true;
      open = nextOpen;
      initialPath = nextInitialPath;
      if (!nextOpen) {
        filesSeq += 1;
        timelineSeq += 1;
        previewSeq += 1;
        diffSeq += 1;
        state = initialState();
        emit();
        return;
      }
      startFilesLoad(nextInitialPath ?? "");
    },
    setQuery(value) {
      if (destroyed) return;
      const current = ++filesSeq;
      timelineSeq += 1;
      previewSeq += 1;
      diffSeq += 1;
      patch({
        query: value,
        selectedPath: "",
        filesStatus: "loading",
        filesError: null,
        versions: [],
        versionsStatus: "idle",
        selectedTimestamp: null,
        preview: { status: "idle" },
        diff: { status: "idle" },
      });
      void Promise.all([queryVault(endpoints(), value), recoveryListPromise])
        .then(([suggested, listed]) => {
          if (current !== filesSeq || destroyed) return;
          patch({
            files: mergeRecoveryFiles(suggested, listed, value),
            filesStatus: "ready",
          });
        })
        .catch((caught: unknown) => {
          if (current !== filesSeq || destroyed) return;
          patch({
            filesStatus: "error",
            filesError: errorMessage(caught),
          });
        });
    },
    setSelectedPath(path) {
      if (destroyed) return;
      patch({ selectedPath: path, restoreError: null });
      loadTimeline(path);
    },
    retryFiles() {
      if (destroyed || !open) return;
      startFilesLoad(initialPath ?? "");
    },
    selectVersion(timestamp) {
      if (destroyed) return;
      patch({ selectedTimestamp: timestamp, restoreError: null });
      loadPreview();
      syncDiff();
    },
    reloadPreview() {
      if (destroyed) return;
      loadPreview();
    },
    setShowDiff(value) {
      if (destroyed) return;
      patch({ showDiff: value });
      syncDiff();
    },
    reloadTimeline() {
      if (destroyed || !open) return;
      patch({ restoreError: state.restoreError });
      loadTimeline(state.selectedPath);
    },
    async restoreSelected() {
      const path = state.selectedPath;
      const timestamp = state.selectedTimestamp;
      if (!path || !timestamp) return false;
      patch({ isRestoring: true, restoreError: null });
      try {
        await endpoints().queries
          .restore_recovery_version({ path, timestamp })
          .then(expectSuccess);
        controller.reloadTimeline();
        return true;
      } catch (caught) {
        patch({ restoreError: errorMessage(caught) });
        return false;
      } finally {
        patch({ isRestoring: false });
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      filesSeq += 1;
      timelineSeq += 1;
      previewSeq += 1;
      diffSeq += 1;
      listeners.clear();
    },
  };

  // Keep selectedVersion reachable for consumers that inspect state directly.
  void selectedVersion;
  return controller;
}
