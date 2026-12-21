/**
 * Note embeds as a block widget: `![[Note]]`, `![[Note#Heading]]`,
 * `![[Note#^block]]`, `![[Note#[^footnote]]]`.
 *
 * Claims below media/drawing/HTML precedence, so resolved media and drawings
 * keep their widgets and everything else falls through here. The embedded note
 * renders through {@link createNoteEmbedSurface} (the existing reading
 * surface); while the raw `![[…]]` is edited the kernel's beside-source preview
 * mounts the identical widget below the line (`reveal: "line"`).
 */
import {
  blockWidgetSpecsFacet,
  type BlockUi,
  type BlockSource,
  type BlockWidgetSpec,
  type DataState,
  type Mounted,
} from "./contract";
import { NOTE_EMBED_THEME, fallbackCard, foldButton, openButton } from "./note-embed-chrome";
import {
  applyNoteEmbedFold,
  syncNoteEmbedRoot,
} from "./note-embed-fold";
import {
  createNoteEmbedBody,
  type NoteEmbedContent,
} from "./note-embed-body";
import {
  invalidateNoteEmbedPath,
  noteEmbedCacheKey,
  noteEmbedRevision,
  readNoteEmbedCache,
  writeNoteEmbedCache,
} from "./note-embed-cache";
import {
  embedBlockReason,
  isEmbeddableNotePath,
  isNoteLikeTarget,
  NoteEmbedError,
  resolveNoteEmbedTarget,
  sliceNoteSection,
  type NoteEmbedTarget,
} from "./note-embed-target";

export { NOTE_EMBED_THEME };
export type { NoteEmbedContent } from "./note-embed-body";

const INTERACTIVE_SELECTOR =
  "a, button, input, textarea, select, label, [role='button'], .cm-live-wikilink, .cm-live-tag, .cm-table-link, .cm-fold-indicator, .cm-foldPlaceholder, .cm-fold-placeholder, .cm-callout-fold";

let nextBodyId = 0;

/** Estimated block height until the nested surface measures itself. */
function noteEmbedEstimatedHeight(source: BlockSource): number {
  const parsed = source.text.match(/^\[\[(.*?)(?:\|.*)?\]\]$/s);
  return (parsed?.[1] ?? "").includes("#") ? 140 : 200;
}

/** The widget span: the `!` of `![[…]]` sits outside the WikiLink node. */
function noteEmbedSpan(source: BlockSource): { from: number; to: number } {
  return {
    from: source.info.startsWith("!") ? source.from - 1 : source.from,
    to: source.to,
  };
}

/** Async-ready marker the PDF export waits on: `loading` until the nested
 *  surface is mounted, then `ready`, or `fallback` for a compact card. */
function setState(
  root: HTMLElement,
  state: "loading" | "ready" | "fallback",
): void {
  root.dataset.noteEmbedState = state;
}

function ensureBodyId(root: HTMLElement): string {
  if (!root.dataset.noteEmbedBodyId) {
    nextBodyId += 1;
    root.dataset.noteEmbedBodyId = `cm-note-embed-body-${nextBodyId}`;
  }
  return root.dataset.noteEmbedBodyId;
}

/** Dataset/ARIA identity of the target, refreshed on every update: a rename
 *  or a created note moves the embed's own attributes with its content. */
function syncTargetAttributes(
  root: HTMLElement,
  target: NoteEmbedTarget | null,
): void {
  if (target?.path) {
    root.dataset.noteEmbedTarget = target.path;
    if (target.subpath) root.dataset.noteEmbedSubpath = target.subpath;
    else delete root.dataset.noteEmbedSubpath;
    root.setAttribute(
      "aria-label",
      `${target.label}${target.subpath ? `#${target.subpath}` : ""} embed`,
    );
    return;
  }
  delete root.dataset.noteEmbedTarget;
  delete root.dataset.noteEmbedSubpath;
  root.removeAttribute("aria-label");
}

function paintTitle(root: HTMLElement, title: string): void {
  let row = root.querySelector<HTMLElement>(".cm-note-embed-title");
  if (!row) {
    row = document.createElement("div");
    row.className = "cm-note-embed-title";
    const label = document.createElement("span");
    label.className = "cm-note-embed-title-label";
    row.appendChild(label);
    const anchor = root.querySelector(
      ".cm-note-embed-compact, .cm-note-embed-body, .cm-note-embed-loading, .cm-note-embed-placeholder",
    );
    root.insertBefore(row, anchor);
  }
  const label = row.querySelector(".cm-note-embed-title-label");
  if (label) label.textContent = title;
}

function paintCompact(
  root: HTMLElement,
  target: NoteEmbedTarget,
): void {
  let compact = root.querySelector<HTMLElement>(".cm-note-embed-compact");
  if (!compact) {
    compact = document.createElement("div");
    compact.className = "cm-note-embed-compact";
    const label = document.createElement("span");
    label.className = "cm-note-embed-compact-label";
    compact.appendChild(label);
    const anchor = root.querySelector(
      ".cm-note-embed-body, .cm-note-embed-loading, .cm-note-embed-placeholder",
    );
    root.insertBefore(compact, anchor);
  }
  const label = compact.querySelector(".cm-note-embed-compact-label");
  if (label) {
    label.textContent = target.subpath
      ? `${target.label}#${target.subpath}`
      : target.label;
  }
}

function ensureChrome(
  root: HTMLElement,
  ui: BlockUi<NoteEmbedContent>,
  getTarget: () => NoteEmbedTarget | null,
): void {
  if (!root.querySelector(".cm-note-embed-fold")) {
    root.prepend(
      foldButton(
        () => Number(root.dataset.noteEmbedFrom),
        ensureBodyId(root),
      ),
    );
  }
  if (!root.querySelector(".cm-note-embed-open")) {
    root.appendChild(openButton(getTarget, ui.host));
  }
  // A repaint may have recreated the fold control; carry the root's collapsed
  // class onto its fresh aria state until the field sync runs.
  applyNoteEmbedFold(root, root.classList.contains("is-collapsed"));
}

function paint(
  root: HTMLElement,
  state: DataState<NoteEmbedContent>,
  target: NoteEmbedTarget | null,
  ui: BlockUi<NoteEmbedContent>,
  body: ReturnType<typeof createNoteEmbedBody>,
  getTarget: () => NoteEmbedTarget | null,
): void {
  const blocked = target?.path ? embedBlockReason(target.path, ui.host) : null;
  if (!target?.path || blocked) {
    body.clear();
    setState(root, "fallback");
    root.replaceChildren(fallbackCard(blocked ?? "unresolved", target, ui.host));
    return;
  }
  if (state.status === "error") {
    body.clear();
    setState(root, "fallback");
    const reason =
      state.error instanceof NoteEmbedError ? state.error.reason : "missing";
    root.replaceChildren(fallbackCard(reason, target, ui.host));
    return;
  }
  if (state.status !== "ready") {
    // A pull-on-read refresh keeps the rendered body: swapping in a loading
    // card would flash on every keystroke in another pane and throw away the
    // nested view's folds and scroll.
    const previous = state.status === "loading" ? state.previous : undefined;
    if (previous !== undefined) {
      body.render(previous);
      if (target?.subpath) root.querySelector(".cm-note-embed-title")?.remove();
      root.querySelector(".cm-note-embed-loading")?.remove();
      setState(root, "ready");
      paintCompact(root, target);
      ensureChrome(root, ui, getTarget);
      syncNoteEmbedRoot(root);
      return;
    }
    if (!root.querySelector(".cm-note-embed-loading")) {
      body.clear();
      setState(root, "loading");
      const loading = document.createElement("div");
      loading.className = "cm-note-embed-loading";
      loading.textContent = "Loading…";
      root.replaceChildren(loading);
    }
    return;
  }
  body.render(state.value);
  root.querySelector(".cm-note-embed-loading")?.remove();
  setState(root, "ready");
  // A whole-note embed is titled by the note; a section embed's heading is
  // its title and gets no extra bar, only the compact card when collapsed.
  // A repoint from a whole note to a section also removes the old row.
  if (!state.value.subpath) paintTitle(root, state.value.title);
  else root.querySelector(".cm-note-embed-title")?.remove();
  paintCompact(root, target);
  ensureChrome(root, ui, getTarget);
  // Data-driven repaints are not view updates; re-read the session fold here
  // so a remounted copy cannot disagree with the field.
  syncNoteEmbedRoot(root);
}

export const noteEmbedBlockSpec: BlockWidgetSpec<NoteEmbedContent> = {
  id: "note-embed",
  claim: (probe, host) => {
    if (probe.node !== "WikiLink") return false;
    if (!probe.info.startsWith("!")) return false;
    if (!host?.findLinkTarget || !host.readNoteText) return false;
    const target = probe.info.slice(1);
    const resolved = host.findLinkTarget(
      target,
      host.sourcePath?.() ?? undefined,
    );
    if (resolved) {
      return resolved.type === "note" && isEmbeddableNotePath(resolved.path);
    }
    // Missing note-like targets get the recoverable fallback card; media and
    // drawings keep their existing chip/card paths.
    return isNoteLikeTarget(target);
  },
  // The `!` of `![[…]]` sits outside the WikiLink node.
  span: noteEmbedSpan,
  // A click on the beside-source copy maps to the source it renders: the
  // whole raw embed, so typing over the selection rewrites the embed.
  contentSpan: noteEmbedSpan,
  fetch: (source, host) => {
    const target = resolveNoteEmbedTarget(source, host);
    const path = target?.path;
    if (!target || !path) return null;
    if (!host.readNoteText || embedBlockReason(path, host)) return null;
    return {
      key: `note-embed:${path}#${target.subpath}`,
      load: async (signal) => {
        const text = await host.readNoteText!(path);
        // The shared flight aborts when its last consumer leaves; a stale
        // read does not deliver into a disposed widget.
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        if (text == null) {
          invalidateNoteEmbedPath(path);
          throw new NoteEmbedError("missing");
        }
        const revision = noteEmbedRevision(text);
        const key = noteEmbedCacheKey(path, target.subpath, revision);
        const cached = readNoteEmbedCache<NoteEmbedContent>(key);
        if (cached) return cached;
        const content: NoteEmbedContent = {
          path,
          subpath: target.subpath,
          title: target.label,
          text: sliceNoteSection(text, target.subpath, host.resolveSubpath),
        };
        writeNoteEmbedCache(key, content);
        return content;
      },
    };
  },
  height: (source) => noteEmbedEstimatedHeight(source),
  editTrigger: "caret",
  editSessionKind: "note-embed",
  previewWhileEditing: true,
  blockLevel: true,
  affectedPaths: (source, host) => {
    const target = resolveNoteEmbedTarget(source, host);
    return target?.path ? [target.path] : [];
  },
  events: "own",
  mount: (source, ui) => {
    const root = document.createElement("div");
    root.className = "cm-note-embed";
    root.setAttribute("role", "group");
    root.dataset.noteEmbedFrom = String(source.from);
    if (source.revealed) root.dataset.besideSource = "true";

    const initialTarget = resolveNoteEmbedTarget(source, ui.host);
    let currentTarget: NoteEmbedTarget | null = initialTarget;
    const getTarget = () => currentTarget;
    syncTargetAttributes(root, initialTarget);

    const body = createNoteEmbedBody({
      root,
      host: () => ui.host,
      viewportGated: source.mode === "live",
      bodyId: () => ensureBodyId(root),
      estimateHeight: noteEmbedEstimatedHeight(source),
      measure: () => ui.measure(),
      onDispose: (fn) => ui.onDispose(fn),
      extraExtensions: [
        blockWidgetSpecsFacet.of(noteEmbedBlockSpec),
        NOTE_EMBED_THEME,
      ],
    });

    paint(root, ui.state, initialTarget, ui, body, getTarget);

    // Clicking anywhere non-interactive reveals the raw `![[…]]` source with a
    // collapsed caret inside it, so the beside-source preview keeps the
    // rendered embed below the editable line. Links, tags, checkboxes and fold
    // controls inside keep their own events. Selecting the whole span instead
    // (the media gesture) would keep the widget rendered under ADR-0142's
    // no-mid-selection-unfold rule and leave the source unusable.
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const hit = event.target as HTMLElement | null;
      if (!hit || hit.closest(INTERACTIVE_SELECTOR)) return;
      // A nested embed owns its own reveal gesture.
      const owner = hit.closest(".cm-note-embed");
      if (owner && owner !== root) return;
      // The beside-source copy is the rendered half of the split view; its
      // frame maps a plain click to "select the source this preview renders"
      // (contentSpan), so that gesture is left alone here.
      if (root.dataset.besideSource === "true") return;
      event.preventDefault();
      event.stopPropagation();
      // Open an edit session selecting the full raw `![[...]]` span so typing
      // immediately rewrites the embed while the beside-source preview stays
      // mounted below (ADR-0146).
      if (ui.openEditSession) ui.openEditSession();
      else ui.reveal();
    };
    root.addEventListener("mousedown", onMouseDown, true);
    ui.onDispose(() => root.removeEventListener("mousedown", onMouseDown, true));

    // Interactive children of the beside-source copy keep their gesture: let
    // their handlers run, then stop the mousedown before the frame's
    // preview-click handler turns it into a whole-span selection.
    const onInteractiveMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      if (root.dataset.besideSource !== "true") return;
      const hit = event.target as HTMLElement | null;
      if (!hit?.closest(INTERACTIVE_SELECTOR)) return;
      event.stopPropagation();
    };
    root.addEventListener("mousedown", onInteractiveMouseDown);
    ui.onDispose(() =>
      root.removeEventListener("mousedown", onInteractiveMouseDown),
    );

    return {
      el: root,
      update(next, nextUi) {
        root.dataset.noteEmbedFrom = String(next.from);
        const target = resolveNoteEmbedTarget(next, nextUi.host);
        currentTarget = target;
        const previousPath = root.dataset.noteEmbedTarget;
        // A rename/repoint makes every cached render of the old key
        // unreachable; drop it now instead of waiting for LRU eviction.
        if (previousPath && previousPath !== target?.path) {
          invalidateNoteEmbedPath(previousPath);
        }
        syncTargetAttributes(root, target);
        paint(root, nextUi.state, target, nextUi, body, getTarget);
      },
    } satisfies Mounted<NoteEmbedContent>;
  },
};
