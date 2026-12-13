import { basename } from "@workspace/utils";
import type { EventBus } from "./EventBus";
import type { CoreTransport } from "./transport";
import type {
  IndexingProgressPayload,
  LinkTargetResult,
  VaultRevisionPayload,
} from "./types";

/** Live indexing progress, as last reported on `vault:indexing-progress`. */
export type VaultIndexingProgress = IndexingProgressPayload;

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

interface SuggestRow {
  path: string;
  name: string;
  kind: string;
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
  private progress: IndexingProgressPayload | null = null;
  private indexing = false;
  private readonly unsubscribe: Array<() => void> = [];

  constructor(
    private readonly transport: CoreTransport,
    events?: Pick<EventBus, "on">,
  ) {
    if (!events) return;
    this.unsubscribe.push(
      events.on("vault:indexing-progress", (payload) => {
        if (payload.total <= 0) return;
        this.progress = { ...payload };
        this.indexing = !(
          payload.indexed >= payload.total || payload.percentage >= 100
        );
      }),
      events.on("vault:indexing-complete", (payload) => {
        this.indexing = false;
        const total =
          payload.total > 0 ? payload.total : (this.progress?.total ?? 0);
        this.progress = {
          total,
          indexed:
            payload.total > 0
              ? payload.total
              : (this.progress?.indexed ?? total),
          percentage: 100,
          phase: this.progress?.phase ?? "",
        };
      }),
      events.on("vault:reset", () => {
        this.indexing = false;
        this.progress = null;
      }),
      events.on("vault:stage", (payload) => {
        if (payload.stage === "ready") this.sessionBootReady = true;
      }),
    );
  }

  /** Drop the `app.events` subscriptions; transport calls keep working. */
  dispose(): void {
    for (const off of this.unsubscribe.splice(0)) off();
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
    return this.indexing;
  }

  /** Last indexing progress report; null before the first one / on reset. */
  get indexingProgress(): IndexingProgressPayload | null {
    return this.progress ? { ...this.progress } : null;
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

  /** Current vault generation + revision (the focus revalidation pull). */
  getRevision(): Promise<VaultRevisionPayload> {
    return this.transport.query<VaultRevisionPayload>("get_vault_revision");
  }

  /** Raw generation-keyed tree bytes from the bulk endpoint. */
  getTreeBytes(sortOrder?: string): Promise<Uint8Array> {
    return this.transport.bulk<Uint8Array>(
      "get_vault_tree",
      sortOrder === undefined ? undefined : { sortOrder },
    );
  }

  /** Alias for {@link getTreeBytes}: the tree is the note listing. */
  getTree(sortOrder?: string): Promise<Uint8Array> {
    return this.getTreeBytes(sortOrder);
  }

  listNotes(sortOrder?: string): Promise<Uint8Array> {
    return this.getTreeBytes(sortOrder);
  }

  readFile(path: string): Promise<string> {
    return this.transport.query<string>("read_file", { path });
  }

  writeFile(path: string, content: string): Promise<string> {
    return this.transport.query<string>("save_note", { path, content });
  }

  writeNote(path: string, content: string): Promise<string> {
    return this.writeFile(path, content);
  }

  saveNote(path: string, content: string): Promise<string> {
    return this.writeFile(path, content);
  }

  /** Rename a path, repointing links the way the core does for notes. */
  renameNote(path: string, newName: string): Promise<RenameNoteResult> {
    return this.transport.query<RenameNoteResult>("rename_note", {
      path,
      new_name: newName,
    });
  }

  renamePath(path: string, newName: string): Promise<RenamePathResult> {
    return this.transport.query<RenamePathResult>("rename_path", {
      path,
      new_name: newName,
    });
  }

  rename(path: string, newName: string): Promise<RenamePathResult> {
    return this.renamePath(path, newName);
  }

  /**
   * Delete by moving to the OS trash. The host command owns the
   * prepare/finalize plan, so no renderer-side plan can leak.
   */
  trashPaths(paths: string[]): Promise<{ success: boolean }> {
    return this.transport.host<{ success: boolean }>("host_trash_paths", {
      paths,
    });
  }

  deletePaths(paths: string[]): Promise<{ success: boolean }> {
    return this.trashPaths(paths);
  }

  createNote(path: string): Promise<{ path: string; name: string }> {
    return this.transport.query<{ path: string; name: string }>("create_note", {
      path,
    });
  }

  createFolder(path: string): Promise<unknown> {
    return this.transport.query("create_folder", { path });
  }

  /**
   * Resolve a link spelling through the core `suggest` ranking. The
   * renderer derives no link keys itself; Rust owns that spelling table.
   */
  async findLinkTarget(
    name: string,
    _sourcePath?: string,
  ): Promise<LinkTargetResult | undefined> {
    const rows = await this.transport.query<SuggestRow[]>("suggest", {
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
