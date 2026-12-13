import type { CoreTransport } from "./transport";
import type { LinkTargetResult, VaultRevisionPayload } from "./types";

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
 * Pull-on-read vault access. Every method is one transport call; nothing is
 * cached on this side — freshness is driven by `app.events` invalidation.
 */
export class VaultClient {
  constructor(private readonly transport: CoreTransport) {}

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
      type: first.kind === "folder" ? "folder" : first.kind === "asset" ? "asset" : "note",
      path: first.path,
      name: first.name,
    };
  }
}
