import { isConflict } from "@workspace/utils/pure";
import type { SavedTextDocument } from "./fingerprint";

/**
 * Public contract of the canonical document authority (ADR-0140/44, #510).
 *
 * A leaf supplies one {@link LeafAdapter}; the authority derives the CAS
 * expectation from the shared baseline.
 */

/** A disk revision: the content revision string, or `null` for expected-absent. */
export type DocumentRev = string | null;

/** Conflict kind surfaced to leases; `null` means no conflict. */
export type DocumentConflictState = "modified" | "deleted" | null;

/** Read-only lease state. */
export type DocumentLeaseState = "clean" | "dirty" | "conflict" | "deleted";

/** CAS expectation the authority derives for every write. */
export interface LeafPersistCas {
  /** Revision the write expects on disk; `null` = expected absent. */
  expected: DocumentRev;
  /** Keep-mine resolution: skip the revision compare. */
  force: boolean;
}

/**
 * Per-leaf adapter. Supplied once per acquire and kept current by the leaf
 * (closures over its refs). `load` reads with a revision; `persist`
 * returns the revision of the written bytes (and, when save-time rewriting
 * applies, the exact written document).
 */
export interface LeafSaveResult<T> {
  /** Revision of the written document. */
  rev: DocumentRev;
  /** Exact document bytes committed; defaults to the sent document. */
  written?: T;
  /** Alias for `written` when an adapter returns the persisted document. */
  doc?: T;
}

export interface LeafSaveSettlement<T> {
  /** Bytes now on disk (may differ from sent after linting). */
  doc: T;
  /** Bytes that were sent to persist. */
  sent: T;
  /** New revision of the written bytes. */
  rev: DocumentRev;
  /** True when this lease performed the write, not a sibling adoption. */
  own: boolean;
}

export interface LeafAdapter<T> {
  /** Current in-memory document, in the shape `persist`/`fingerprint` take. */
  serialize(): T;
  /** Read the document currently on disk together with its revision and
   * optional backend-computed saved-text fingerprint. */
  load(): Promise<{ doc: T; rev: DocumentRev; fingerprint?: string }>;
  /** Persist under the CAS expectation; resolves with the written revision,
   * optionally carrying the exact written bytes when they differ. */
  persist(
    doc: T,
    cas: LeafPersistCas,
  ): Promise<DocumentRev | LeafSaveResult<T>>;
  /** Fingerprint used to tell an own-save echo from a real external edit. */
  fingerprint(doc: T): string;
  /**
   * Apply an externally read document to the leaf's live state. A `false`
   * verdict is a refusal (conflict reload stays fail-closed); `void` means
   * applied without a verdict.
   */
  apply(doc: T, rev: DocumentRev): boolean | void | Promise<boolean | void>;
  /**
   * One pane notification after a write settles (own write or sibling
   * adoption), carrying the written bytes and new revision. A `false` verdict
   * refuses the bytes (treated like a refused `apply`).
   */
  onSaved?(
    doc: T,
    rev: DocumentRev,
    context?: { sent: T; own: boolean },
  ): boolean | void | Promise<boolean | void>;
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
  /** Canonical saved-text fingerprint of the shared baseline. */
  getSavedFingerprint(): string;
  /** Length encoded in the baseline fingerprint, if it is a saved-text one. */
  getSavedLength(): number | undefined;
  /** True when `text` matches the canonical saved baseline. */
  matchesSavedText(text: string): boolean;
  /** Doc-side saved match: rejects on length/sample before materializing. */
  matchesSavedDoc(doc: SavedTextDocument): boolean;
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
  rebase(doc: unknown, rev: DocumentRev, fingerprint?: string): void;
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

/** True for the coded conflict contract. */
export function isDocumentConflictError(err: unknown): boolean {
  return err instanceof DocumentConflictError || isConflict(err);
}
