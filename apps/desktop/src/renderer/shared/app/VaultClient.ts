import type {
  CodedTransportError,
  DirectTransport,
  Suggestion,
  TransportErrorCode,
  TransportOutcome,
} from "@workspace/platform";
import { basename, isMarkdownPath } from "@workspace/utils";
import type { EventBus } from "./EventBus";
import type {
  IndexingProgressPayload,
  LinkTargetResult,
  VaultRevisionPayload,
} from "./types";

/** Thrown when a direct-port call returns a coded failure. */
export class DirectCallError extends Error {
  readonly code: TransportErrorCode;
  readonly endpoint: string;

  constructor(error: CodedTransportError) {
    super(`${error.code} (${error.endpoint}): ${error.message}`);
    this.name = "DirectCallError";
    this.code = error.code;
    this.endpoint = error.endpoint;
  }
}

/** Unwrap a direct-transport outcome, throwing its coded error on failure. */
export function expectDirectValue<T>(outcome: TransportOutcome<T>): T {
  if (!outcome.ok) throw new DirectCallError(outcome.error);
  return outcome.value;
}

/** Vault-tree sort orders, mirroring the generated `FileSortOrder` union. */
export type VaultTreeSortOrder =
  "name-asc" | "name-desc" | "mtime-desc" | "mtime-asc" | "ctime-desc" | "ctime-asc";

/** Live indexing progress, as last reported on `vault:indexing-progress`. */
export type VaultIndexingProgress = IndexingProgressPayload;

/**
 * The single hub-owned indexing snapshot (ADR-0140 decision 43): every
 * consumer (status bar, editor/view services gate) reads this object
 * instead of keeping a private copy of the progress/settled state.
 * `settleEpoch` bumps once per completed indexing run — including a
 * run that completes via a terminal 100% progress report and a
 * `vault:reset` — so settled subscribers can dedupe by epoch.
 */
export interface VaultIndexingSnapshot {
  isIndexing: boolean;
  progress: IndexingProgressPayload | null;
  settleEpoch: number;
}

function progressEqual(
  a: IndexingProgressPayload | null,
  b: IndexingProgressPayload | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.total === b.total &&
    a.indexed === b.indexed &&
    a.percentage === b.percentage &&
    a.phase === b.phase
  );
}

/**
 * Session facts the wiring layer seeds after boot / vault switch. Fields
 * left undefined keep their current values; `vaultPath: null` clears the
 * session (and the derived name) again.
 */
export interface VaultSessionInfo {
  vaultPath?: string | null;
  vaultName?: string | null;
  bootReady?: boolean;
}

/** Wire result of `rename_note` (the platform barrel does not re-export it). */
export interface RenameNoteResult {
  path: string;
  name: string;
  updated_files: string[];
}

/** Wire result of `rename_path` (the platform barrel does not re-export it). */
export interface RenamePathResult {
  path: string;
  name: string;
  moved: Array<[string, string]>;
  updated_files: string[];
}

/**
 * Vault access on the hub: pull-on-read transport calls, plus the
 * lightweight session + indexing snapshot consumers (StatusBar and
 * session wiring) read synchronously. The snapshot tracks
 * `vault:indexing-progress`, `vault:indexing-complete`, `vault:reset`
 * and `vault:stage` on `app.events`; session identity itself is seeded
 * through {@link setSessionInfo} because the boot result, not an event,
 * carries the vault path.
 */
export class VaultClient {
  private sessionVaultPath: string | null = null;
  private sessionVaultName: string | null = null;
  private sessionBootReady = false;
  private snapshot: VaultIndexingSnapshot = {
    isIndexing: false,
    progress: null,
    settleEpoch: 0,
  };
  private settledForCurrentRun = false;
  private readonly indexingListeners = new Set<() => void>();
  private readonly filePaths = new Set<string>();
  private readonly markdownPaths = new Set<string>();
  private readonly unsubscribe: Array<() => void> = [];
  private readonly treeFlights = new Map<string, Promise<Uint8Array>>();
  private revisionFlight: Promise<VaultRevisionPayload> | null = null;

  constructor(
    private readonly transport: DirectTransport,
    events?: Pick<EventBus, "on">,
  ) {
    if (!events) return;
    this.unsubscribe.push(
      events.on("vault:indexing-progress", (payload) => {
        if (payload.total <= 0) return;
        const complete =
          payload.indexed >= payload.total || payload.percentage >= 100;
        if (complete) {
          // Terminal progress settles an active run; with no active run it
          // re-arms the dedupe so the run's own `indexing-complete` (which
          // follows terminal progress on a fast re-run) still settles.
          if (this.snapshot.isIndexing) {
            this.settledForCurrentRun = true;
            this.publish({
              isIndexing: false,
              progress: { ...payload },
              settleEpoch: this.snapshot.settleEpoch + 1,
            });
          } else {
            this.settledForCurrentRun = false;
            this.publish({
              isIndexing: false,
              progress: { ...payload },
              settleEpoch: this.snapshot.settleEpoch,
            });
          }
          return;
        }
        this.settledForCurrentRun = false;
        this.publish({
          isIndexing: true,
          progress: { ...payload },
          settleEpoch: this.snapshot.settleEpoch,
        });
      }),
      events.on("vault:indexing-complete", (payload) => {
        const prevProgress = this.snapshot.progress;
        const total =
          payload.total > 0 ? payload.total : (prevProgress?.total ?? 0);
        const progress: IndexingProgressPayload = {
          total,
          indexed:
            payload.total > 0
              ? payload.total
              : (prevProgress?.indexed ?? total),
          percentage: 100,
          phase: prevProgress?.phase ?? "",
        };
        if (!this.settledForCurrentRun) {
          this.settledForCurrentRun = true;
          this.publish({
            isIndexing: false,
            progress,
            settleEpoch: this.snapshot.settleEpoch + 1,
          });
        } else {
          this.publish({
            isIndexing: false,
            progress,
            settleEpoch: this.snapshot.settleEpoch,
          });
        }
      }),
      events.on("vault:changed", (batch) => {
        if (batch.truncated) {
          this.filePaths.clear();
          this.markdownPaths.clear();
          return;
        }
        for (const change of batch.changes) {
          if (change.oldPath) this.removePath(change.oldPath);
          if (change.kind === "removed") {
            this.removePath(change.path);
          } else {
            this.addPath(change.path);
          }
        }
      }),
      events.on("vault:reset", () => {
        this.settledForCurrentRun = false;
        // A reset bumps settleEpoch: surfaces that deferred work during
        // the superseded run retry against the new epoch.
        this.publish({
          isIndexing: false,
          progress: null,
          settleEpoch: this.snapshot.settleEpoch + 1,
        });
        this.filePaths.clear();
        this.markdownPaths.clear();
      }),
      events.on("vault:stage", (payload) => {
        if (payload.stage === "ready") this.sessionBootReady = true;
      }),
    );
  }

  /** Drop the `app.events` subscriptions; transport calls keep working. */
  dispose(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    this.indexingListeners.clear();
    this.treeFlights.clear();
    this.revisionFlight = null;
  }

  /**
   * Replace the indexing snapshot and notify subscribers — but only when
   * something actually changed, so `indexingSnapshot` identity is stable
   * between changes (`useSyncExternalStore` contract).
   */
  private publish(next: VaultIndexingSnapshot): void {
    const prev = this.snapshot;
    if (
      prev.isIndexing === next.isIndexing &&
      prev.settleEpoch === next.settleEpoch &&
      progressEqual(prev.progress, next.progress)
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of Array.from(this.indexingListeners)) {
      try {
        listener();
      } catch (err) {
        console.error("[VaultClient] indexing listener failed:", err);
      }
    }
  }

  /**
   * Subscribe to indexing-snapshot changes. The listener runs on every
   * published change (progress reports included); settled consumers dedupe
   * on `indexingSnapshot.settleEpoch`.
   */
  subscribeIndexing(listener: () => void): () => void {
    this.indexingListeners.add(listener);
    return () => {
      this.indexingListeners.delete(listener);
    };
  }

  private addPath(path: string): void {
    this.filePaths.add(path);
    if (isMarkdownPath(path)) this.markdownPaths.add(path);
  }

  private removePath(path: string): void {
    this.filePaths.delete(path);
    this.markdownPaths.delete(path);
  }

  /**
   * File paths seen in accepted `vault:changed` batches for the current
   * vault epoch. A truncated batch clears the sets (its change list is
   * capped), so a re-derive through the tree pull repopulates them.
   */
  listFilePaths(): string[] {
    return [...this.filePaths];
  }

  /** Markdown subset of {@link listFilePaths}. */
  getMarkdownFiles(): string[] {
    return [...this.markdownPaths];
  }

  /** Active vault root, as seeded by the wiring layer; null pre-boot. */
  get vaultPath(): string | null {
    return this.sessionVaultPath;
  }

  /** Display name: an explicit session name wins, else the path basename. */
  get vaultName(): string | null {
    if (this.sessionVaultName) return this.sessionVaultName;
    if (!this.sessionVaultPath) return null;
    return basename(this.sessionVaultPath) || null;
  }

  /** True once the boot stage reported ready (or seeded as such). */
  get bootReady(): boolean {
    return this.sessionBootReady;
  }

  /** True while the last progress report was incomplete. */
  get isIndexing(): boolean {
    return this.snapshot.isIndexing;
  }

  /** Last indexing progress report; null before the first one / on reset. */
  get indexingProgress(): IndexingProgressPayload | null {
    const progress = this.snapshot.progress;
    return progress ? { ...progress } : null;
  }

  /** Immutable indexing snapshot; identity changes only on a published change. */
  get indexingSnapshot(): VaultIndexingSnapshot {
    return this.snapshot;
  }

  /** Session snapshot for consumers that read all three facts at once. */
  get sessionInfo(): Required<VaultSessionInfo> {
    return {
      vaultPath: this.vaultPath,
      vaultName: this.vaultName,
      bootReady: this.sessionBootReady,
    };
  }

  /**
   * Seed session facts from the boot result or a vault switch. Naming a
   * new `vaultPath` without a `vaultName` re-derives the name from the
   * new path instead of keeping the previous vault's name.
   */
  setSessionInfo(info: VaultSessionInfo): void {
    if ("vaultPath" in info) {
      this.sessionVaultPath = info.vaultPath ?? null;
      if (!("vaultName" in info)) this.sessionVaultName = null;
    }
    if ("vaultName" in info) {
      this.sessionVaultName = info.vaultName ?? null;
    }
    if (info.bootReady !== undefined) {
      this.sessionBootReady = info.bootReady;
    }
  }

  /** One direct-port call, unwrapped to its value or coded error. */
  private async call<T>(
    command: string,
    args?: Record<string, unknown>,
  ): Promise<T> {
    return expectDirectValue(await this.transport.send<T>(command, args));
  }

  /** Current vault generation + revision; concurrent pulls share one flight. */
  getRevision(): Promise<VaultRevisionPayload> {
    if (this.revisionFlight) return this.revisionFlight;
    const flight = this.call<VaultRevisionPayload>("get_vault_revision");
    this.revisionFlight = flight;
    const clear = (): void => {
      if (this.revisionFlight === flight) this.revisionFlight = null;
    };
    flight.then(clear, clear);
    return flight;
  }

  /** Raw tree bytes; concurrent pulls for one sort order share a flight. */
  getTreeBytes(sortOrder?: VaultTreeSortOrder): Promise<Uint8Array> {
    const key = sortOrder ?? "";
    const existing = this.treeFlights.get(key);
    if (existing) return existing;
    const flight = (async (): Promise<Uint8Array> =>
      expectDirectValue(
        await this.transport.sendBinary(
          "get_vault_tree",
          sortOrder === undefined ? undefined : { sortOrder },
        ),
      ))();
    this.treeFlights.set(key, flight);
    const clear = (): void => {
      if (this.treeFlights.get(key) === flight) this.treeFlights.delete(key);
    };
    flight.then(clear, clear);
    return flight;
  }

  /** Alias for {@link getTreeBytes}: the tree is the note listing. */
  getTree(sortOrder?: VaultTreeSortOrder): Promise<Uint8Array> {
    return this.getTreeBytes(sortOrder);
  }

  listNotes(sortOrder?: VaultTreeSortOrder): Promise<Uint8Array> {
    return this.getTreeBytes(sortOrder);
  }

  readFile(path: string): Promise<string> {
    return this.call<string>("read_file", { path });
  }

  writeFile(path: string, content: string): Promise<string> {
    return this.call<string>("save_note", { path, content });
  }

  writeNote(path: string, content: string): Promise<string> {
    return this.writeFile(path, content);
  }

  saveNote(path: string, content: string): Promise<string> {
    return this.writeFile(path, content);
  }

  /** Rename a path, repointing links the way the core does for notes. */
  renameNote(path: string, newName: string): Promise<RenameNoteResult> {
    return this.call<RenameNoteResult>("rename_note", {
      path,
      new_name: newName,
    });
  }

  renamePath(path: string, newName: string): Promise<RenamePathResult> {
    return this.call<RenamePathResult>("rename_path", {
      path,
      new_name: newName,
    });
  }

  rename(path: string, newName: string): Promise<RenamePathResult> {
    return this.renamePath(path, newName);
  }

  /**
   * Delete via OS trash (host command owns the plan). The direct transport
   * routes host commands to its host adapter.
   */
  trashPaths(paths: string[]): Promise<{ success: boolean }> {
    return this.call<{ success: boolean }>("host_trash_paths", { paths });
  }

  deletePaths(paths: string[]): Promise<{ success: boolean }> {
    return this.trashPaths(paths);
  }

  /** Create a note from its display name and parent folder (`CreateEntryArgs`). */
  createNote(
    name: string,
    parent: string | null = null,
  ): Promise<{ path: string; name: string }> {
    return this.call<{ path: string; name: string }>("create_note", {
      name,
      parent,
    });
  }

  /** Create a folder from its display name and parent folder (`CreateEntryArgs`). */
  createFolder(
    name: string,
    parent: string | null = null,
  ): Promise<{ success: boolean }> {
    return this.call<{ success: boolean }>("create_folder", {
      name,
      parent,
    });
  }

  /** Resolve a link spelling via core `suggest`; Rust owns the spelling table. */
  async findLinkTarget(
    name: string,
    _sourcePath?: string,
  ): Promise<LinkTargetResult | undefined> {
    const rows = await this.call<Suggestion[]>("suggest", {
      query: name,
      mode: "link",
      limit: 5,
    });
    const first = rows[0];
    if (!first) return undefined;
    return {
      type:
        first.kind === "folder"
          ? "folder"
          : first.kind === "asset"
            ? "asset"
            : "note",
      path: first.path,
      name: first.name,
    };
  }
}
