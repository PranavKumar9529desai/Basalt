/**
 * Note embeds as a block widget: `![[Note]]`, `![[Note#Heading]]`,
 * `![[Note#^block]]`, `![[Note#[^footnote]]]`.
 *
 * Claims below media/drawing/HTML precedence, so resolved media and drawings
 * keep their widgets and everything else falls through here. The embedded note
 * renders through {@link createNoteEmbedSurface} (the existing reading
 * surface); while the raw `![[…]]` is edited the kernel's beside-source preview
 * mounts the identical widget below the line (`reveal: "inside"`).
 */
import type {
  BlockUi,
  BlockWidgetSpec,
  DataState,
  Mounted,
} from "./contract";
import { fallbackCard, foldButton, openButton } from "./note-embed-chrome";
import {
  applyNoteEmbedFold,
  syncNoteEmbedRoot,
} from "./note-embed-fold";
import {
  embedBlockReason,
  isEmbeddableNotePath,
  isNoteLikeTarget,
  NoteEmbedError,
  resolveNoteEmbedTarget,
  sliceNoteSection,
  type NoteEmbedTarget,
} from "./note-embed-target";
import { createNoteEmbedSurface } from "./note-embed-surface";

export { NOTE_EMBED_THEME } from "./note-embed-chrome";

export interface NoteEmbedContent {
  path: string;
  subpath: string;
  title: string;
  text: string;
}

const INTERACTIVE_SELECTOR =
  "a, button, input, textarea, select, label, [role='button'], .cm-live-wikilink, .cm-live-tag, .cm-table-link";

let nextBodyId = 0;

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

function paintTitle(root: HTMLElement, title: string): void {
  let row = root.querySelector<HTMLElement>(".cm-note-embed-title");
  if (!row) {
    row = document.createElement("div");
    row.className = "cm-note-embed-title";
    const label = document.createElement("span");
    label.className = "cm-note-embed-title-label";
    row.appendChild(label);
    const anchor = root.querySelector(
      ".cm-note-embed-compact, .cm-note-embed-body, .cm-note-embed-loading",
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
      ".cm-note-embed-body, .cm-note-embed-loading",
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
  target: NoteEmbedTarget,
  ui: BlockUi<NoteEmbedContent>,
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
    root.appendChild(openButton(target, ui.host));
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
  mountChild: (data: NoteEmbedContent) => void,
  clearChild: () => void,
): void {
  const blocked = target?.path ? embedBlockReason(target.path, ui.host) : null;
  if (!target?.path || blocked) {
    clearChild();
    setState(root, "fallback");
    root.replaceChildren(fallbackCard(blocked ?? "unresolved", target, ui.host));
    return;
  }
  if (state.status === "error") {
    clearChild();
    setState(root, "fallback");
    const reason =
      state.error instanceof NoteEmbedError ? state.error.reason : "missing";
    root.replaceChildren(fallbackCard(reason, target, ui.host));
    return;
  }
  if (state.status !== "ready") {
    if (!root.querySelector(".cm-note-embed-loading")) {
      clearChild();
      setState(root, "loading");
      const loading = document.createElement("div");
      loading.className = "cm-note-embed-loading";
      loading.textContent = "Loading…";
      root.replaceChildren(loading);
    }
    return;
  }
  mountChild(state.value);
  root.querySelector(".cm-note-embed-loading")?.remove();
  setState(root, "ready");
  // A whole-note embed is titled by the note; a section embed's heading is
  // its title and gets no extra bar, only the compact card when collapsed.
  if (!state.value.subpath) paintTitle(root, state.value.title);
  paintCompact(root, target);
  ensureChrome(root, target, ui);
  // Data-driven repaints are not view updates; re-read the session fold here
  // so a remounted copy cannot disagree with the field.
  syncNoteEmbedRoot(root);
}

export const noteEmbedBlockSpec: BlockWidgetSpec<NoteEmbedContent> = {
  id: "note-embed",
  claim: (probe, host) => {
    if (probe.node !== "WikiLink" || probe.raw) return false;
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
  span: (source) => ({
    from: source.info.startsWith("!") ? source.from - 1 : source.from,
    to: source.to,
  }),
  fetch: (source, host) => {
    const target = resolveNoteEmbedTarget(source, host);
    const path = target?.path;
    if (!target || !path) return null;
    if (!host.readNoteText || embedBlockReason(path, host)) return null;
    return {
      key: `note-embed:${path}#${target.subpath}`,
      load: async (signal) => {
        const text = await host.readNoteText!(path);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        if (text == null) throw new NoteEmbedError("missing");
        return {
          path,
          subpath: target.subpath,
          title: target.label,
          text: sliceNoteSection(text, target.subpath, host.resolveSubpath),
        } satisfies NoteEmbedContent;
      },
    };
  },
  height: (source) => {
    const parsed = source.text.match(/^\[\[(.*?)(?:\|.*)?\]\]$/s);
    return (parsed?.[1] ?? "").includes("#") ? 140 : 200;
  },
  reveal: "inside",
  previewWhileEditing: true,
  selectable: true,
  events: "own",
  mount: (source, ui) => {
    const root = document.createElement("div");
    root.className = "cm-note-embed";
    root.setAttribute("role", "group");
    root.dataset.noteEmbedFrom = String(source.from);
    if (source.revealed) root.dataset.besideSource = "true";

    const target = resolveNoteEmbedTarget(source, ui.host);
    if (target?.path) {
      root.dataset.noteEmbedTarget = target.path;
      if (target.subpath) root.dataset.noteEmbedSubpath = target.subpath;
      root.setAttribute(
        "aria-label",
        `${target.label}${target.subpath ? `#${target.subpath}` : ""} embed`,
      );
    }

    let child: ReturnType<typeof createNoteEmbedSurface> | null = null;
    let surfaceEl: HTMLElement | null = null;
    let renderedKey = "";
    const clearChild = () => {
      child?.destroy();
      child = null;
      surfaceEl?.remove();
      surfaceEl = null;
      renderedKey = "";
    };
    ui.onDispose(clearChild);

    const mountChild = (data: NoteEmbedContent) => {
      const key = `${data.path}#${data.subpath}\u0000${data.text}`;
      if (key === renderedKey) return;
      clearChild();
      const surface = document.createElement("div");
      surface.className = "cm-note-embed-body sat-prose";
      surface.id = ensureBodyId(root);
      root.appendChild(surface);
      child = createNoteEmbedSurface(surface, {
        host: ui.host,
        path: data.path,
        text: data.text,
      });
      surfaceEl = surface;
      renderedKey = key;
      ui.measure();
    };

    paint(root, ui.state, target, ui, mountChild, clearChild);

    // Clicking anywhere non-interactive selects the raw `![[…]]` source so it
    // can be edited; links, tags and checkboxes inside keep their own events.
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const hit = event.target as HTMLElement | null;
      if (!hit || hit.closest(INTERACTIVE_SELECTOR)) return;
      // A nested embed owns its own selection gesture.
      const owner = hit.closest(".cm-note-embed");
      if (owner && owner !== root) return;
      event.preventDefault();
      event.stopPropagation();
      ui.select?.();
    };
    root.addEventListener("mousedown", onMouseDown, true);
    ui.onDispose(() => root.removeEventListener("mousedown", onMouseDown, true));

    return {
      el: root,
      update(next, nextUi) {
        root.dataset.noteEmbedFrom = String(next.from);
        paint(
          root,
          nextUi.state,
          resolveNoteEmbedTarget(next, nextUi.host),
          nextUi,
          mountChild,
          clearChild,
        );
      },
    } satisfies Mounted<NoteEmbedContent>;
  },
};
