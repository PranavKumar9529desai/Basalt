import type {
  FrontmatterModel,
  OnPasteLandedFn,
} from "@workspace/editor/types";
import {
  type ContextMenuState,
  type QueryResult,
  type TaskQuery,
} from "@workspace/editor";
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { ViewTabInfo } from "@workspace/app-api";
import type { EditorViewServices } from "../../types";
import type { LinkSuggestion, SaveStatus } from "../../../vault/types";

export interface NoteReadResult {
  content: string;
  rev: string;
  viewState?: unknown;
  /** Rust-computed saved-text fingerprint; absent on legacy/fallback payloads. */
  fingerprint?: string;
}

export interface SaveNoteOptions {
  expectedRev?: string | null;
  force?: boolean;
}

export interface SaveNoteWithRevResult {
  content: string;
  rev: string;
}

export interface SaveConflictCopyResult {
  path: string;
  name: string;
  rev: string;
}

/**
 * The note I/O surface the controller talks to — a structural subset of
 * `useNoteIO`'s return (the persistence paths plus the two setters that
 * carry strings out of CM into UI state). Keeping this an interface (rather
 * than importing the hook) means the controller stays testable without
 * React: a fake `NoteIO` is a plain object.
 */
export interface NoteIO {
  readFile: (path: string) => Promise<string>;
  readFileWithRev?: (path: string) => Promise<NoteReadResult>;
  /** Save and return the exact text committed to disk — the backend may
   * apply save-time linting, so the written text can differ from `content`. */
  saveFile: (path: string, content: string) => Promise<string>;
  saveFileWithRev?: (
    path: string,
    content: string,
    options?: SaveNoteOptions,
  ) => Promise<SaveNoteWithRevResult>;
  saveConflictCopy?: (
    path: string,
    content: string,
  ) => Promise<SaveConflictCopyResult>;
  setStatus: (status: string | null) => void;
  setSaveStatus: (status: SaveStatus) => void;
  onFetchLinks: (query: string) => Promise<LinkSuggestion[]>;
  onFetchTags: (query: string) => Promise<string[]>;
  runQuery: (dql: string) => Promise<QueryResult>;
  runTasksQuery: (query: TaskQuery) => Promise<QueryResult>;
  parseFrontmatter: (text: string) => FrontmatterModel | null;
  onPasteImage?: (data: Uint8Array, filename: string) => Promise<string | null>;
  pickImage?: () => Promise<{ data: Uint8Array; filename: string } | null>;
  onPasteHtml?: (html: string, sourceUrl: string | null, plain: string) => Promise<string | null>;
  /** The rich paste's inserted text and span — scopes a detached upgrade. */
  onPasteLanded?: OnPasteLandedFn;
  onPasteFile?: (uri: string, filename: string) => Promise<string | null>;
  urlLinkFormatter?: (url: string, selectionText: string) => string | null;
  /** Drop cached single-flight reads for a path (or all paths). */
  invalidateNoteCache?: (path?: string) => void;
}

export interface EditorControllerOptions {
  leafId?: string;
  io: NoteIO;
  services: EditorViewServices;
  keybindingService: KeybindingService;
  currentTab: ViewTabInfo | null;
  setContextMenuState: (state: ContextMenuState | null) => void;
  onStatus: (status: string | null) => void;
  onConflictChange?: (conflict: boolean) => void;
  /**
   * Vault indexing state, injected so block widgets hold their results while
   * the index is partial (ADR-038) and `packages/editor` stays app-free.
   */
  isIndexing?: () => boolean;
  /** Notifies the leaf when a tab document has been loaded or reloaded. */
  onDocumentReady?: (path: string) => void;
  /** Notifies the leaf when a tab document read failed. */
  onDocumentLoadError?: (path: string) => void;
  onTableCursorChange?: (
    state: { inTable: boolean; row: number; col: number } | null,
  ) => void;
}
