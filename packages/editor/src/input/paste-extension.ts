import { EditorView } from "@codemirror/view";
import { StateField, Transaction, type Extension } from "@codemirror/state";
import {
  buildRichPasteChoices,
  extractFileUris,
  looksLikeUri,
} from "./paste-utils";
import type {
  AmbiguousPasteRequest,
  AmbiguousPasteResolver,
  OnPasteFileFn,
  OnPasteHtmlFn,
  OnPasteImageFn,
  OnPasteLandedFn,
  PasteRichChoice,
  UrlLinkFormatterFn,
} from "../types";
import { cleanPaste } from "./paste-cleaner";

/// Custom DataTransfer type set by the `editor:paste-formatted` command
/// (Cmd/Ctrl+Shift+V). When present, the paste pipeline runs the format-paste
/// reconstruction pass in addition to the always-on artifact stripping
/// (`cleanPaste(..., { format: true })`, ADR-105).
export const FORMAT_PASTE_MARKER = "application/x-basalt-format-paste";

/// Custom DataTransfer type carrying the page URL a browser copy came from,
/// read by the host from the raw OS flavour. Native pastes never set it.
export const SOURCE_URL_PASTE_MARKER = "application/x-basalt-source-url";

export type { AmbiguousPasteRequest, AmbiguousPasteResolver, PasteRichChoice };
export {
  buildRichPasteChoices,
  extractFileUris,
  looksLikeUri,
  type RichPasteChoices,
} from "./paste-utils";
export { cleanPaste, type CleanPasteOptions } from "./paste-cleaner";

/**
 * Callbacks for the rich-paste pipeline. All stays in `packages/editor`
 * as pure injections — the feature layer owns IPC (ADR-015 rule 2).
 */
export interface PasteCallbacks {
  /** Save pasted image bytes into the vault; returns `![[rel]]` target. */
  onPasteImage?: OnPasteImageFn;
  /** The text the rich paste actually landed, and where (see
   *  `OnPasteLandedFn`). */
  onPasteLanded?: OnPasteLandedFn;
  /** Convert pasted HTML to Markdown insert text. Never policy-gated: the
   *  extension applies the active paste mode (`getPasteMode`) at insert
   *  time so the Paste-As picker can offer BOTH flavors afterwards. The
   *  plain flavour is already in the document; `null` keeps it. */
  onPasteHtml?: OnPasteHtmlFn;
  /** Save an external file (uri-list) into the vault; returns insert text. */
  onPasteFile?: OnPasteFileFn;
  /** Smart-paste: wrap a pasted URL around the current selection. */
  urlLinkFormatter?: UrlLinkFormatterFn;
  /** Active Files & Links paste mode — the default when rich/plain differ. */
  getPasteMode?: () => "smart" | "keep-formatting" | "plain-text";
  /** Inline Paste-As chooser (VS Code PostEditWidget) for ambiguous pastes.
   *  The default applies first; the host surfaces the alternatives near the
   *  paste point and `resolve` swaps the just-inserted text if the user
   *  picks a different flavor (`null` keeps the default). */
  onAmbiguousPaste?: (
    request: AmbiguousPasteRequest,
    resolve: AmbiguousPasteResolver,
  ) => void;
}

/** The one paste whose text is still pending a Paste-As swap, per view. */
interface PendingPasteAs {
  view: EditorView;
  /** Document identity at paste time; the offer dies with a tab switch. */
  docId: symbol;
  from: number;
  to: number;
  inserted: string;
  alternative: string;
  defaultId: PasteRichChoice;
}

const pendingPasteAsByView = new WeakMap<EditorView, PendingPasteAs>();

/**
 * Paste pipeline — dispatch by MIME type:
 *
 *   1. `image/*` items   → save to vault (onPasteImage) → insert `![[rel]]`
 *   2. `file://` uri-list → save external file to vault (onPasteFile)
 *   3. `text/html`        → plain lands now, Markdown upgrade replaces it
 *   4. `text/plain` URL + non-empty selection → smart link wrap
 *   5. default            → plain-text insert (CM built-in)
 *
 * Every insert is a single `view.dispatch` = one undo step (file save +
 * text insert undo together); the two-phase rich paste merges its provisional
 * plain insert and its upgrade into that same step. Returns an empty extension
 * when no callback is supplied (no-op).
 */
/**
 * Last paste per editor view. Every paste bumps it at the handler entry (so a
 * plain-text or URL paste also invalidates an older in-flight async result),
 * and async paths bump it again when they start.
 */
const pasteGeneration = new WeakMap<EditorView, number>();

/**
 * Document identity, carried in editor state. The desktop controller reuses one
 * `EditorView` across tabs via `view.setState(otherDocState)`, so an async paste
 * must compare the identity it started on before dispatching into what may now
 * be a different note. `update` keeps the id stable across edits (a tab switch
 * installs a different state, whose `create` minted a different symbol).
 */
const pasteDocIdentity = StateField.define<symbol>({
  create: () => Symbol("paste-doc"),
  update: (id) => id,
});

/** What an async paste started from, so its late result can prove it still
 *  belongs to the same document and the same paste generation. */
interface PasteGuard {
  docId: symbol;
  generation: number;
  /** Whether the view was mounted at paste time; a detached view (jsdom) has
   *  no `isConnected` to lose, so only a mounted one is checked for it. */
  wasConnected: boolean;
}

function beginAsyncPaste(view: EditorView): PasteGuard {
  const generation = (pasteGeneration.get(view) ?? 0) + 1;
  pasteGeneration.set(view, generation);
  return {
    docId: view.state.field(pasteDocIdentity),
    generation,
    wasConnected: view.dom.isConnected,
  };
}

/** Whether the view accepts input at all: not read-only and still editable
 *  (`EditorView.editable` is the facet hosts toggle for non-editable panes). */
function isEditable(view: EditorView): boolean {
  return !view.state.readOnly && view.state.facet(EditorView.editable);
}

/** A late paste result may land only while the view still shows the same
 *  document, is editable, is still mounted (if it was), and no newer paste has
 *  superseded it. */
function pasteStillApplies(view: EditorView, guard: PasteGuard): boolean {
  if (guard.wasConnected && !view.dom.isConnected) return false;
  if (!isEditable(view)) return false;
  if (view.state.field(pasteDocIdentity, false) !== guard.docId) return false;
  return pasteGeneration.get(view) === guard.generation;
}

export function pasteExtension(callbacks: PasteCallbacks): Extension {
  const { onPasteImage, onPasteHtml, onPasteFile, urlLinkFormatter } =
    callbacks;
  if (!onPasteImage && !onPasteHtml && !onPasteFile && !urlLinkFormatter) {
    return [];
  }

  return [
    pasteDocIdentity,
    EditorView.domEventHandlers({
      paste(event, view) {
        if (!isEditable(view)) return false;
        const data = (event as ClipboardEvent).clipboardData;
        if (!data) return false;
        // A new paste supersedes any outstanding Paste-As offer and any async
        // paste still in flight in this view, so an older result cannot land
        // on top of this one.
        pendingPasteAsByView.delete(view);
        pasteGeneration.set(view, (pasteGeneration.get(view) ?? 0) + 1);
        // Format paste (Cmd/Ctrl+Shift+V) reconstructs terminal-flattened
        // markdown; normal paste only strips terminal artifacts (ADR-105).
        const isFormatted = data.getData(FORMAT_PASTE_MARKER) === "1";
        // Cleaned once; every downstream insert path (HTML, URL wrap, plain,
        // Paste-As flavors) shares it so flavors never disagree.
        const plain = cleanPaste(data.getData("text/plain") ?? "", {
          format: isFormatted,
        });

        // 1. Images — raw binary on the clipboard. Highest priority: a browser
        //    copy of an image also carries text/html + plain (the page URL).
        if (onPasteImage) {
          const imageItems = Array.from(data.items).filter((item) =>
            item.type.startsWith("image/"),
          );
          if (imageItems.length > 0) {
            event.preventDefault();
            const guard = beginAsyncPaste(view);
            const jobs = imageItems.map(async (item) => {
              const file = item.getAsFile();
              if (!file) return null;
              const buf = await file.arrayBuffer();
              return onPasteImage(
                new Uint8Array(buf),
                file.name || "pasted-image.png",
              );
            });
            void Promise.all(jobs)
              .then((relPaths) => {
                if (!pasteStillApplies(view, guard)) return;
                const inserts = relPaths
                  .filter((p): p is string => Boolean(p))
                  .map((p) => `![[${p}]]`);
                if (inserts.length > 0) dispatchInsert(view, inserts.join("\n"));
              })
              .catch(() => {
                // Reading the image bytes or saving them failed; nothing lands.
              });
            return true;
          }
        }

        // 2. External files — `file://` entries in the uri-list (paste from the
        //    OS file manager). Non-file URIs (http…) fall through to text paths.
        if (onPasteFile) {
          const files = extractFileUris(data);
          if (files.length > 0) {
            event.preventDefault();
            const guard = beginAsyncPaste(view);
            const jobs = files.map(async ({ uri, filename }) =>
              onPasteFile(uri, filename),
            );
            void Promise.all(jobs)
              .then((inserts) => {
                if (!pasteStillApplies(view, guard)) return;
                const text = inserts
                  .filter((t): t is string => Boolean(t))
                  .join("\n");
                if (text) dispatchInsert(view, text);
                // An empty conversion leaves the selection alone: fall back
                // only when there is plain text to put there instead.
                else if (plain && pasteStillApplies(view, guard))
                  dispatchPlainFallback(view, plain);
              })
              .catch(() => {
                // Saving failed; keep the plain flavor rather than dropping
                // the paste (an empty insert would wipe the selection).
                if (plain && pasteStillApplies(view, guard))
                  dispatchPlainFallback(view, plain);
              });
            return true;
          }
        }

        // 3. HTML — rich content pasted from browsers/apps. The plain flavour
        //    lands first (nothing waits on the host round-trip); the converted
        //    Markdown then replaces it as ONE undo step. If the host call fails
        //    the plain insert simply stands — the note is never left empty.
        const html = data.getData("text/html");
        if (html && onPasteHtml) {
          event.preventDefault();
          const sourceUrl = data.getData(SOURCE_URL_PASTE_MARKER) || null;
          const { from, to } = view.state.selection.main;
          // Both dispatches share one timestamp: the history field merges an
          // adjacent change made at the same time into the same undo group, so
          // undo removes the whole paste even when the host call outlasts it.
          const time = Date.now();
          const guard = beginAsyncPaste(view);
          if (plain) {
            view.dispatch({
              changes: { from, to, insert: plain },
              selection: { anchor: from + plain.length },
              annotations: Transaction.time.of(time),
              userEvent: "input.paste",
              scrollIntoView: true,
            });
          }
          void onPasteHtml(html, sourceUrl, plain, time).then((md) => {
            if (!md) return;
            // A newer paste or another document owns the view now; stale.
            if (!pasteStillApplies(view, guard)) return;
            if (!plain) {
              // Nothing provisional was inserted, so there is no range to verify:
              // land the Markdown wherever the cursor is now.
              const selection = view.state.selection.main;
              view.dispatch({
                changes: { from: selection.from, to: selection.to, insert: md },
                selection: { anchor: selection.from + md.length },
                annotations: Transaction.time.of(time),
                userEvent: "input.paste",
                scrollIntoView: true,
              });
              callbacks.onPasteLanded?.(
                { from: selection.from, to: selection.from + md.length },
                md,
              );
              return;
            }
            // Never clobber text the user typed through the placeholder.
            if (view.state.sliceDoc(from, from + plain.length) !== plain)
              return;
            const cleaned = cleanPaste(md, { format: isFormatted });
            const mode = callbacks.getPasteMode?.() ?? "smart";
            const choices = buildRichPasteChoices(cleaned, plain, mode);
            const leadText = choices.lead === "keep-formatting" ? md : plain;
            if (leadText !== plain) {
              view.dispatch({
                changes: { from, to: from + plain.length, insert: leadText },
                selection: { anchor: from + leadText.length },
                annotations: Transaction.time.of(time),
                userEvent: "input.paste",
                scrollIntoView: true,
              });
            }
            if (leadText) {
              callbacks.onPasteLanded?.(
                { from, to: from + leadText.length },
                leadText,
              );
            }
            if (
              !leadText ||
              !choices.ambiguous ||
              !callbacks.onAmbiguousPaste
            ) {
              return;
            }
            const alternative =
              choices.alternative === "keep-formatting" ? md : plain;
            const pending: PendingPasteAs = {
              view,
              docId: guard.docId,
              from,
              to: from + leadText.length,
              inserted: leadText,
              alternative,
              defaultId: choices.lead,
            };
            pendingPasteAsByView.set(view, pending);
            callbacks.onAmbiguousPaste(
              {
                options: [
                  { id: "keep-formatting", label: "Keep formatting" },
                  { id: "plain-text", label: "Plain text" },
                ],
                defaultId: choices.lead,
                anchor: pasteAnchor(view, from),
              },
              (id) => applyPasteAsChoice(pending, id, callbacks.onPasteLanded),
            );
          }).catch(() => {
            // Conversion failed: the provisional plain insert simply stands.
          });
          return true;
        }

        // 4. Smart URL wrap — pasting a URL turns the selection into a link
        //    (Obsidian smart paste). The formatter owns the policy: it may
        //    decline (null → default plain paste) or, in "always" mode, wrap a
        //    bare URL with no selection (`[url](url)`). Format paste skips the
        //    wrap — it's a deliberate "paste as text" gesture.
        if (
          !isFormatted &&
          plain &&
          urlLinkFormatter &&
          looksLikeUri(plain.trim())
        ) {
          const { from, to } = view.state.selection.main;
          const selected = view.state.sliceDoc(from, to);
          const insert = urlLinkFormatter(plain.trim(), selected);
          if (insert) {
            event.preventDefault();
            view.dispatch({
              changes: { from, to, insert },
              selection: { anchor: from + insert.length },
              userEvent: "input.paste",
              scrollIntoView: true,
            });
            return true;
          }
        }

        // 5. Plain text — the common path. Insert the cleaned text (always-on
        //    artifact stripping, ADR-105) instead of returning false to let the
        //    browser do it raw.
        if (plain) {
          event.preventDefault();
          dispatchInsert(view, plain);
          return true;
        }

        return false;
      },
    }),
  ];
}

/** Replace every selected range with `text`, cursor after each insert. */
function dispatchInsert(view: EditorView, text: string) {
  view.dispatch(view.state.replaceSelection(text), {
    userEvent: "input.paste",
    scrollIntoView: true,
  });
}

/** Whatever CM would insert for plain text (used when an async converter declines). */
function dispatchPlainFallback(view: EditorView, text: string) {
  dispatchInsert(view, text);
}

/** Swap the just-inserted paste for the alternative flavor, only while the
 *  range still holds exactly what we wrote (user hasn't kept typing there). */
function applyPasteAsChoice(
  pending: PendingPasteAs,
  id: PasteRichChoice | null,
  onLanded?: OnPasteLandedFn,
) {
  if (pendingPasteAsByView.get(pending.view) !== pending) return;
  pendingPasteAsByView.delete(pending.view);
  if (id === null || id === pending.defaultId) return;
  // The offer is stale once the pane switched documents or stopped accepting
  // input (read-only or non-editable).
  if (!isEditable(pending.view)) return;
  if (pending.view.state.field(pasteDocIdentity, false) !== pending.docId)
    return;
  try {
    const current = pending.view.state.sliceDoc(pending.from, pending.to);
    if (current !== pending.inserted) return;
    pending.view.dispatch({
      changes: {
        from: pending.from,
        to: pending.to,
        insert: pending.alternative,
      },
      selection: { anchor: pending.from + pending.alternative.length },
      userEvent: "input.paste",
      scrollIntoView: true,
    });
    onLanded?.(
      { from: pending.from, to: pending.from + pending.alternative.length },
      pending.alternative,
    );
  } catch {
    // View closed — nothing to swap.
  }
}

/** Page coordinates just below the paste point, for the floating chooser. */
function pasteAnchor(view: EditorView, pos: number): { x: number; y: number } {
  let rect: { left: number; bottom: number } | null = null;
  try {
    rect = view.coordsAtPos(pos);
  } catch {
    // No layout yet (view just mounted, or a detached host): the chooser still
    // needs an anchor, so fall back to the editor's box.
  }
  if (rect) return { x: rect.left, y: rect.bottom };
  const dom = view.dom.getBoundingClientRect();
  return { x: dom.left, y: dom.top };
}
