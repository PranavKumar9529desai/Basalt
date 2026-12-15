import { SingleFlight } from "@workspace/ui";
import {
  materializePasteArtifact,
  materializePasteAssets,
  queries,
  suggestFiles,
  type DirectTransport,
  type MaterializedPasteAsset,
  type SendOutcome,
  type TransportErrorCode,
  type TransportOutcome,
} from "@workspace/platform";
import type { QueryResult, TaskQuery } from "@workspace/editor";
import { normalizePasteMediaFetch, type PastePolicy } from "@workspace/views";
import { Transaction } from "@codemirror/state";
import { isPasteCurrent } from "./pasteAsPicker";
import type { LinkSuggestion, SaveStatus } from "../types";

import { GenerationFlight } from "./generationFlight";
import { parseFrontmatter } from "./frontmatter";
import { beginPaste, recordPasteOutcome } from "./pasteAsPicker";
import { getEditorControllerRegistry } from "./registry";
import type { NoteIO, NoteReadResult, SaveConflictCopyResult, SaveNoteOptions, SaveNoteWithRevResult } from "./controller/types";

/**
 * Stateless note I/O service behind `useNoteIO`, React-free so the controller
 * and tests can build a real `NoteIO` without a component tree. Owns NO
 * document state (that lives in CodeMirror); it wraps the transport and the
 * single-flight policy, with the two UI setters injected to stay pure.
 */

/** Transport note IO rides: the direct port transport in the app
 * (`useNoteIO`), the legacy query adapter when none is wired. */
export type NoteIoTransport = Pick<DirectTransport, "send" | "sendBytes">;

/** A coded note-IO failure. `code` is the contract saveCas conflict
 * detection branches on (ADR-0140 decision 10); message text carries none. */
export class NoteIoError extends Error {
  readonly code: TransportErrorCode;
  readonly endpoint: string;
  constructor(error: { code: TransportErrorCode; endpoint: string; message: string }) {
    super(`${error.code} (${error.endpoint}): ${error.message}`);
    this.name = "NoteIoError";
    this.code = error.code;
    this.endpoint = error.endpoint;
  }
}

function expectTransport<T>(outcome: TransportOutcome<T>): T {
  if (!outcome.ok) throw new NoteIoError(outcome.error);
  return outcome.value;
}

function sendCmd<T>(transport: NoteIoTransport, command: string, args?: Record<string, unknown>): Promise<T> {
  return transport.send<T>(command, args).then(expectTransport);
}

type QueryFn = (args?: Record<string, unknown>) => Promise<SendOutcome<unknown>>;

/** Legacy query-table transport for callers with no direct port (tests, web
 * preview). A CAS conflict carries no code on this path and reads `internal`
 * until the platform singleton wires every caller to the direct transport. */
export function createLegacyNoteIoTransport(): NoteIoTransport {
  const send = async <T>(command: string, args?: Record<string, unknown>): Promise<TransportOutcome<T>> => {
    const fn = (queries as unknown as Record<string, QueryFn | undefined>)[command];
    if (!fn) return { ok: false, error: { code: "unknown_command", endpoint: command, message: `unknown command: ${command}` } };
    const outcome = await fn(args);
    if (outcome.ok) return outcome as TransportOutcome<T>;
    const { code } = outcome.error;
    const mapped = code === "stale_generation" || code === "core_restarted" || code === "transport_unavailable" ? code : "internal";
    return { ok: false, error: { code: mapped, endpoint: command, message: outcome.error.message } };
  };
  return {
    send,
    sendBytes: (command, args, bytes) =>
      send(command === "save_attachment_bytes" ? "save_attachment" : command, command === "save_attachment_bytes" ? { ...args, data: Array.from(bytes) } : args),
  };
}

let legacyTransport: NoteIoTransport | null = null;
function defaultTransport(): NoteIoTransport {
  return (legacyTransport ??= createLegacyNoteIoTransport());
}

/** Single-flight dedup for task queries: one IPC round-trip per in-flight
 * query; the entry drops on settle so stale results never stick around. */
let taskQueryFlight: SingleFlight<QueryResult> | null = null;

// Constructed on first use: SingleFlight comes from a shared chunk that can
// still be initializing when this module is evaluated through a bundle cycle.
function tasksFlight(): SingleFlight<QueryResult> {
  return (taskQueryFlight ??= new SingleFlight<QueryResult>());
}

function runTasksQueryOnce(query: TaskQuery, transport: NoteIoTransport): Promise<QueryResult> {
  return tasksFlight().do(JSON.stringify(query), () =>
    sendCmd<QueryResult>(transport, "get_tasks"),
  );
}

let readFlight: GenerationFlight<string> | null = null;
let readRevFlight: GenerationFlight<NoteReadResult> | null = null;

export function prefetchNote(path: string, transport: NoteIoTransport = defaultTransport()): Promise<string> {
  if (!path || path.startsWith("view://")) return Promise.resolve("");
  return (readFlight ??= new GenerationFlight<string>()).do(path, () =>
    sendCmd<string>(transport, "open_note", { path }),
  );
}

export function readNoteWithRev(path: string, transport: NoteIoTransport = defaultTransport()): Promise<NoteReadResult> {
  if (!path || path.startsWith("view://")) {
    return Promise.resolve({ content: "", rev: "" });
  }
  return (readRevFlight ??= new GenerationFlight<NoteReadResult>()).do(path, async () => {
    const bundle = await sendCmd<{ content: string; rev: string; viewState: string | null }>(transport, "open_note_bundle", { path });
    if (!bundle.viewState) return { content: bundle.content, rev: bundle.rev };
    try {
      return { content: bundle.content, rev: bundle.rev, viewState: JSON.parse(bundle.viewState) };
    } catch {
      return { content: bundle.content, rev: bundle.rev };
    }
  });
}

export function invalidateNoteCache(path?: string): void {
  readFlight?.invalidate(path);
  readRevFlight?.invalidate(path);
}

/** One paste through `basalt-paste::normalize`. */
interface PasteArtifactPayload {
  extension: string;
  content: string;
}

interface NormalizePasteResult {
  markdown: string;
  lane: "markdown" | "inlineHtml" | "svgAsset" | "widgetAsset";
  assets: { url: string; alt: string | null }[];
  warnings: string[];
  artifact: PasteArtifactPayload | null;
  /** Carved widget islands; the Markdown carries `U+E001<index>U+E001` at
   *  each island's position (Rust `basalt_paste::carve`). */
  islands: PasteArtifactPayload[];
}

/**
 * A Markdown image target — `![alt](url)`. Group 1 is the URL the asset plan
 * carries, so it is the join key between the paste and the written file.
 */
const IMAGE_TARGET = /!\[([^\]]*)\]\(\s*([^)\s]+)\s*\)/g;

/** Rust's island sentinel — `U+E001 index U+E001` (the math rule already owns
 *  `U+E000`, so the two cannot collide). */
const ISLAND_SENTINEL = /\u{E001}(\d+)\u{E001}/gu;

/** Swap each island sentinel for its written file's embed; a failed write
 * drops the sentinel and keeps the prose. Pure, so exported for direct test. */
export function replaceIslandSentinels(
  markdown: string,
  paths: ReadonlyArray<string | null>,
): { text: string; failed: number } {
  let failed = 0;
  const text = markdown.replace(ISLAND_SENTINEL, (_whole, digits: string) => {
    const path = paths[Number(digits)];
    if (!path) {
      failed += 1;
      return "";
    }
    return `![[${path}]]`;
  });
  return { text, failed };
}

/** Every image target in `doc` whose URL now has a vault path, as CodeMirror
 * change specs. Pure for testability; the caller dispatches the result. */
export interface AssetEmbedChange {
  from: number;
  to: number;
  insert: string;
}

export function assetEmbedChanges(
  doc: string,
  urlToPath: ReadonlyMap<string, string>,
  /** Only matches inside this span are rewritten. A detached upgrade (image
   *  materialization) must not touch an identical URL that was already in the
   *  note before the paste. Omitted = whole document. */
  scope?: { from: number; to: number },
): AssetEmbedChange[] {
  const changes: AssetEmbedChange[] = [];
  for (const match of doc.matchAll(IMAGE_TARGET)) {
    const alt = match[1];
    const url = match[2];
    const path = url ? urlToPath.get(url) : undefined;
    if (!path || match.index === undefined) continue;
    if (scope && (match.index < scope.from || match.index >= scope.to)) continue;
    changes.push({
      from: match.index,
      to: match.index + match[0].length,
      // `![[path|alt]]` keeps the caption/accessibility text the markdown had.
      insert: alt ? `![[${path}|${alt}]]` : `![[${path}]]`,
    });
  }
  return changes;
}

/** Text the last rich paste actually landed, when it carried image markup.
 *  Reset by the next rich paste; absent = fall back to the whole note. */
let lastLanded: { text: string } | null = null;

/** Where the last landing sits in `doc` now, or undefined when it moved. */
function landedScope(doc: string): { from: number; to: number } | undefined {
  if (!lastLanded) return undefined;
  const at = doc.indexOf(lastLanded.text);
  if (at === -1) return undefined;
  return { from: at, to: at + lastLanded.text.length };
}

/** Rewrite the image embeds of the live document(s) after materialization:
 * only targets whose URL produced a file, all in one undo step per pane. */
function applyAssetEmbeds(
  notePath: string | null,
  urlToPath: ReadonlyMap<string, string>,
  at: number,
): void {
  // No note path: cannot tell which pane the paste landed in, so rewriting
  // every mounted editor would touch documents this paste never touched.
  if (!notePath) return;
  getEditorControllerRegistry()?.forEach((controller) => {
    const tabPath = controller.activeTab()?.path ?? null;
    if (tabPath !== notePath) return;
    const view = controller.getView();
    if (!view) return;
    const doc = view.state.doc.toString();
    const changes = assetEmbedChanges(doc, urlToPath, landedScope(doc));
    if (changes.length === 0) return;
    // Same `time` as the provisional insert: history merges adjacent changes
    // stamped together, so the embed rewrite undoes with the paste rather than
    // costing a second Cmd+Z.
    view.dispatch({ changes, annotations: Transaction.time.of(at) });
  });
}

interface NoteIOUi {
  /** Direct port transport; absent = legacy query adapter. */
  transport?: NoteIoTransport;
  /** Status line under the editor (I/O feedback: save/open errors). */
  setStatus: (status: string | null) => void;
  /** Re-scan the vault tree after an app-initiated attachment write: those
   *  writes emit no watcher event, so the link index would stay stale and the
   *  pasted widget's card would not resolve until a restart. */
  refreshTree?: () => Promise<void>;
  /** Active tab's save state (saved | saving | unsaved | conflict). */
  setSaveStatus: (status: SaveStatus) => void;
  /** Paste policy read at paste time (shell-injected; the feature never
   *  imports the settings feature). */
  getPastePolicy?: () => Pick<PastePolicy, "pasteMediaFetch"> | undefined;
  getActiveNote?: () => { path: string; name: string } | null;
}

/** Build the full `NoteIO` contract with the UI setters wired in. */
export function createNoteIO({
  transport,
  setStatus,
  setSaveStatus,
  getPastePolicy,
  refreshTree,
  getActiveNote,
}: NoteIOUi): NoteIO {
  const tp = transport ?? defaultTransport();
  /**
   * Turn a paste's images into vault files, detached from the paste: the text
   * is already in the document, so the rewrite lands in a later dispatch.
   * Failures aggregate into ONE paste warning — never one per image.
   */
  async function materializePastedAssets(
    token: number,
    result: NormalizePasteResult,
    notePath: string | null,
    at: number,
  ): Promise<void> {
    if (result.assets.length === 0) return;
    try {
      const materialized: MaterializedPasteAsset[] =
        await materializePasteAssets(notePath, result.assets);
      const urlToPath = new Map<string, string>();
      let failed = 0;
      for (const asset of materialized) {
        if (asset.path) urlToPath.set(asset.url, asset.path);
        else if (asset.warning) failed += 1;
      }
      // A later paste owns the surface now; its document is not ours to rewrite.
      if (!isPasteCurrent(token)) return;
      if (urlToPath.size > 0) {
        applyAssetEmbeds(notePath, urlToPath, at);
        void refreshTree?.();
      }
      if (failed > 0) recordPasteOutcome(token, { failedMedia: failed });
    } catch (err) {
      // Images are an upgrade; a failed upgrade must not surface as an error.
      console.error("[noteIO] materialize_paste_assets failed:", err);
    }
  }

  return {
    setStatus,
    setSaveStatus,

    readFile: (path: string) => prefetchNote(path, tp),
    readFileWithRev: (path: string) => readNoteWithRev(path, tp),
    // Invalidation runs after the write resolves (see GenerationFlight).
    saveFile: async (path: string, content: string) => {
      const written = await sendCmd<string>(tp, "save_note", { path, content });
      invalidateNoteCache(path);
      return written;
    },
    saveFileWithRev: async (path: string, content: string, options?: SaveNoteOptions) => {
      const saved = await sendCmd<SaveNoteWithRevResult>(tp, "save_note_with_rev", {
        path, content, expected_rev: options?.expectedRev ?? null, force: options?.force ?? false,
      });
      invalidateNoteCache(path);
      return saved;
    },
    saveConflictCopy: async (path: string, content: string) => {
      const saved = await sendCmd<SaveConflictCopyResult>(tp, "save_conflict_copy", { path, content });
      void refreshTree?.();
      return saved;
    },

    async onFetchLinks(query: string): Promise<LinkSuggestion[]> {
      try {
        // One suggester for every surface: graph-supplied candidates (link keys,
        // backlinks) scored by the shared matcher. `mode: "link"` ranks by
        // popularity and flags ambiguous titles.
        const suggestions = await suggestFiles({
          query,
          mode: "link",
          limit: 20,
        });
        return suggestions.map((s) => ({
          name: s.name,
          path: s.path,
          type: s.kind === "folder" ? "folder" : "note", // asset (`.base`) = file target
        }));
      } catch (err) {
        // A rejected wire contract must not look like "this vault has no matches".
        console.error("[noteIO] suggest failed:", err);
        return [];
      }
    },

    async onFetchTags(query: string): Promise<string[]> {
      try {
        return await sendCmd<string[]>(tp, "autocomplete_tags", { prefix: query });
      } catch {
        return [];
      }
    },

    runQuery: (dql: string) => sendCmd<QueryResult>(tp, "run_query", { dql }),

    runTasksQuery: (query: TaskQuery) => runTasksQueryOnce(query, tp),

    async onPasteImage(
      data: Uint8Array,
      filename: string,
    ): Promise<string | null> {
      // A paste of raw bytes still owns the paste surface: the previous
      // paste's provenance and warnings must not survive it.
      beginPaste(null);
      try {
        const notePath = getActiveNote?.()?.path ?? null;
        const result = await expectTransport(
          await tp.sendBytes<{ path: string }>("save_attachment_bytes", {
            name: filename,
            note_path: notePath,
          }, data),
        );
        void refreshTree?.();
        return result.path;
      } catch (err) {
        console.error("[noteIO] save_attachment_bytes failed:", err);
        return null;
      }
    },

    /** Scopes the detached image upgrade to the text this paste landed. A
     *  plain-text landing is no scope: its Markdown upgrade carries the image
     *  syntax, so the whole-note fallback stays in charge until then. */
    onPasteLanded: (_span, text) => {
      lastLanded = text.includes("![") ? { text } : null;
    },

    async onPasteHtml(
      html: string,
      sourceUrl?: string | null,
      plain?: string,
      at?: number,
    ): Promise<string | null> {
      // Every paste owns the provenance/warning surface; a late result from the
      // previous paste carries a stale token and is dropped.
      const token = beginPaste(sourceUrl ?? null);
      lastLanded = null;
      try {
        const result = await sendCmd<NormalizePasteResult>(tp, "normalize_paste", {
          html,
          plain: plain ?? "",
          source_url: sourceUrl ?? null,
        });
        const warning = result.warnings[0];
        if (warning) setStatus(warning);

        // Carved islands land before the Markdown: the extension inserts the
        // returned text in one dispatch, so each embed must already name the
        // file that was written (unlike images, there is no later rewrite).
        if (result.islands && result.islands.length > 0) {
          const notePath = getActiveNote?.()?.path ?? null;
          const paths: (string | null)[] = [];
          for (const island of result.islands) {
            try {
              const saved = await materializePasteArtifact(notePath, island);
              paths.push(saved.path);
            } catch (err) {
              console.error("[noteIO] materialize_paste_artifact failed:", err);
              paths.push(null);
            }
          }
          void refreshTree?.();
          const { text, failed } = replaceIslandSentinels(result.markdown, paths);
          if (failed > 0) setStatus("Some widget islands could not be saved — the text around them was kept.");
          recordPasteOutcome(token, { lane: "markdown", widgetUnsupported: false });
          if (normalizePasteMediaFetch(getPastePolicy?.()?.pasteMediaFetch) !== "off") {
            void materializePastedAssets(token, result, notePath, at ?? Date.now());
          }
          return text || null;
        }

        // The asset lanes land as files: write the document, then embed it. A
        // failure keeps the converted Markdown rather than losing the paste.
        if (result.artifact) {
          try {
            const saved = await materializePasteArtifact(
              getActiveNote?.()?.path ?? null,
              result.artifact,
            );
            void refreshTree?.();
            recordPasteOutcome(token, { lane: result.lane, widgetUnsupported: false });
            return `![[${saved.path}]]`;
          } catch (err) {
            console.error("[noteIO] materialize_paste_artifact failed:", err);
            setStatus("Could not save the pasted widget — kept as Markdown.");
          }
        }
        recordPasteOutcome(token, {
          lane: result.lane,
          // No save path for an interactive paste yet: the Markdown we have is
          // the honest fallback, said once at the paste point.
          widgetUnsupported: result.lane === "widgetAsset",
        });
        // Images materialize after the Markdown lands: a slow fetch stays
        // off the paste path.
        if (normalizePasteMediaFetch(getPastePolicy?.()?.pasteMediaFetch) !== "off") {
          void materializePastedAssets(token, result, getActiveNote?.()?.path ?? null, at ?? Date.now());
        }
        return result.markdown ? result.markdown : null;
      } catch (err) {
        // The plain flavour is already in the document; one warning, no throw.
        console.error("[noteIO] normalize_paste failed:", err);
        setStatus("Paste conversion failed — plain text was kept.");
        return null;
      }
    },

    async onPasteFile(uri: string, _filename: string): Promise<string | null> {
      beginPaste(null);
      try {
        const notePath = getActiveNote?.()?.path ?? null;
        const result = await sendCmd<{ path: string }>(tp, "copy_attachment_from_path", { source_path: uri, note_path: notePath });
        void refreshTree?.();
        // The paste pipeline inserts this string verbatim — emit the embed.
        return `![[${result.path}]]`;
      } catch (err) {
        console.error("[noteIO] copy_attachment_from_path failed:", err);
        return null;
      }
    },

    urlLinkFormatter: (url: string, selectionText: string): string =>
      `[${selectionText}](${url})`,

    parseFrontmatter,
  };
}
