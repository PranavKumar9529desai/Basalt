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
import { fallbackCard, openButton } from "./note-embed-chrome";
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

function paintTitle(root: HTMLElement, title: string): void {
  let row = root.querySelector<HTMLElement>(".cm-note-embed-title");
  if (!row) {
    row = document.createElement("div");
    row.className = "cm-note-embed-title";
    const label = document.createElement("span");
    label.className = "cm-note-embed-title-label";
    row.appendChild(label);
    root.prepend(row);
  }
  const label = row.querySelector(".cm-note-embed-title-label");
  if (label) label.textContent = title;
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
    root.replaceChildren(fallbackCard(blocked ?? "unresolved", target, ui.host));
    return;
  }
  if (state.status === "error") {
    clearChild();
    const reason =
      state.error instanceof NoteEmbedError ? state.error.reason : "missing";
    root.replaceChildren(fallbackCard(reason, target, ui.host));
    return;
  }
  if (state.status !== "ready") {
    if (!root.querySelector(".cm-note-embed-loading")) {
      clearChild();
      const loading = document.createElement("div");
      loading.className = "cm-note-embed-loading";
      loading.textContent = "Loading…";
      root.replaceChildren(loading);
    }
    return;
  }
  mountChild(state.value);
  root.querySelector(".cm-note-embed-loading")?.remove();
  // A whole-note embed is titled by the note; a section embed's heading is
  // its title and gets no extra bar.
  if (!state.value.subpath) paintTitle(root, state.value.title);
  if (!root.querySelector(".cm-note-embed-open")) {
    root.prepend(openButton(target, ui.host));
  }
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
