import { isConflict } from "@workspace/utils/pure";

/**
 * Public contract of the canonical document authority (ADR-0140/44, #510).
 *
 * A leaf supplies one {@link LeafAdapter}; the authority derives the CAS
 * expectation, so a leaf can never express a blind save.
 */

/** A disk revision: the content revision string, or `null` for expected-absent. */
export type DocumentRev = string | null;

/** Conflict kind surfaced to leases; `null` means no conflict. */
export type DocumentConflictState = "modified" | "deleted" | null;

/** Read-only lease state. */
export type DocumentLeaseState = "clean" | "dirty" | "conflict" | "deleted";

/** CAS expectation the authority derives for every write. */
export interface LeafPersistCas {
  /** Revision the write expects on disk; `null` = expected absent. Never blind. */
  expected: DocumentRev;
  /** Keep-mine resolution: skip the revision compare. */
  force: boolean;
}

/**
 * Per-leaf adapter. Supplied once per acquire and kept current by the leaf
 * (closures over its refs). `load` always reads with a revision; `persist`
 * always returns the revision of the written bytes.
 */
export interface LeafAdapter<T> {
  /** Current in-memory document, in the shape `persist`/`fingerprint` take. */
  serialize(): T;
  /** Read the document currently on disk together with its revision. */
  load(): Promise<{ doc: T; rev: DocumentRev }>;
  /** Persist under the CAS expectation; resolves with the written revision. */
  persist(doc: T, cas: LeafPersistCas): Promise<DocumentRev>;
  /** Fingerprint used to tell an own-save echo from a real external edit. */
  fingerprint(doc: T): string;
  /**
   * Apply an externally read document to the leaf's live state. A `false`
   * verdict is a refusal (conflict reload stays fail-closed); `void` means
   * applied without a verdict.
   */
  apply(doc: T, rev: DocumentRev): boolean | void | Promise<boolean | void>;
  /** UI only: conflict state flipped for this path. */
  onConflict?(state: Exclude<DocumentConflictState, null> | null): void;
  /** UI only: lease state changed (dirty dot, status line). */
  onStateChange?(state: DocumentLeaseState): void;
}

/** Handle a leaf holds for one open document. */
export interface DocumentLease {
  readonly path: string;
  readonly leafId: string;
  state(): DocumentLeaseState;
  /** The shared per-path baseline revision (the next save's expectation). */
  revision(): DocumentRev;
  /** Mark the document edited: re-dirties and arms the debounced save. */
  mutated(): void;
  /** Cancel the debounce and save now under CAS. */
  flush(): Promise<void>;
  /** Conflict resolution: force-save the in-memory bytes. */
  resolveKeepMine(): Promise<void>;
  /**
   * Conflict resolution: discard edits by applying a fresh disk read.
   * Fail-closed: a failed read applies nothing and keeps the conflict.
   */
  resolveReload(): Promise<void>;
  /** Refresh the shared baseline from a verified leaf read. */
  rebase(doc: unknown, rev: DocumentRev): void;
  /** Unmount: flush under CAS (unless conflicted/discarded) then unregister. */
  release(): Promise<void>;
}

export interface AcquireOptions {
  /** Debounce window for autosaves on this path. */
  debounceMs?: number;
}

/** Coded error identity for a stale document save (ADR-0140 decision 10). */
export const DOCUMENT_CONFLICT_CODE = "conflict" as const;

/** Rejection carried by a save whose disk revision moved past the baseline. */
export class DocumentConflictError extends Error {
  readonly code: typeof DOCUMENT_CONFLICT_CODE = DOCUMENT_CONFLICT_CODE;

  constructor(message = "Document changed on disk before save") {
    super(message);
    this.name = "DocumentConflictError";
  }
}

/** True only for the coded conflict contract, never for message text. */
export function isDocumentConflictError(err: unknown): boolean {
  return err instanceof DocumentConflictError || isConflict(err);
}
