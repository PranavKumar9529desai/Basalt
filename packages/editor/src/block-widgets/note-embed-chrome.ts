/**
 * Note-embed chrome: the title-row open action, the compact fallback card and
 * the widget theme. Kept apart from the spec so each module owns one job.
 */
import { EditorView } from "@codemirror/view";
import { leafModeOrDefault } from "@workspace/utils";
import { createIconSvg } from "@workspace/ui/components/icons";
import type { BlockHost } from "./contract";
import {
  fallbackMessage,
  type NoteEmbedFallbackReason,
  type NoteEmbedTarget,
} from "./note-embed-target";

/** Top-right "open to edit" action: opens the source note at its subpath in
 *  edit mode, honoring modifier leaf modes. */
export function openButton(
  target: NoteEmbedTarget,
  host: BlockHost,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cm-note-embed-open";
  button.setAttribute("aria-label", "Open note to edit");
  button.replaceChildren(
    createIconSvg("pencil", { size: 14, stroke: 2 }) ??
      document.createDocumentFragment(),
  );
  const open = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!target.path) return;
    const options = {
      mode: leafModeOrDefault(event),
      ...(target.subpath ? { subpath: target.subpath } : {}),
    };
    if (host.openLinkToEdit) host.openLinkToEdit(target.path, options);
    else host.openLink?.(target.path, options);
  };
  button.addEventListener("click", open);
  button.addEventListener("auxclick", (event) => {
    if (event.button === 1) open(event);
  });
  return button;
}

/** Compact one-line card for a target that cannot render here. Clicking it
 *  opens the note, or creates it when it does not exist yet. */
export function fallbackCard(
  reason: NoteEmbedFallbackReason,
  target: NoteEmbedTarget | null,
  host: BlockHost,
): HTMLElement {
  const card = document.createElement("div");
  card.className = "cm-note-embed-fallback";
  card.dataset.noteEmbedFallback = reason;
  card.setAttribute("role", "button");
  card.tabIndex = 0;
  const label = target?.label || target?.raw || "Note";
  const message = fallbackMessage(reason);
  card.setAttribute("aria-label", `${message}: ${label}`);

  const icon = document.createElement("span");
  icon.className = "cm-note-embed-fallback-icon";
  icon.replaceChildren(
    createIconSvg("file-text", { size: 14, stroke: 2 }) ??
      document.createDocumentFragment(),
  );
  const name = document.createElement("span");
  name.className = "cm-note-embed-fallback-label";
  name.textContent = label;
  const why = document.createElement("span");
  why.className = "cm-note-embed-fallback-reason";
  why.textContent = message;
  card.append(icon, name, why);

  const open = (event: MouseEvent | KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const mode = leafModeOrDefault(event);
    const subpath = target?.subpath || undefined;
    const link = target?.path || target?.raw || label;
    host.openLink?.(link, { mode, subpath });
  };
  card.addEventListener("click", open);
  card.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    open(event);
  });
  return card;
}

/** Chrome for note embeds. Kept with the widget family so every surface that
 *  mounts the spec (the note editor and each nested reading surface) carries
 *  the same presentation. */
export const NOTE_EMBED_THEME = EditorView.baseTheme({
  ".cm-note-embed": {
    position: "relative",
    display: "block",
    boxSizing: "border-box",
    margin: "0.25em 0",
    padding: "4px 10px 4px 12px",
    borderLeft: "3px solid var(--sat-accent-primary)",
    borderRadius: "var(--sat-radius-sm, 4px)",
    backgroundColor: "var(--sat-surface-2)",
    maxHeight: "4000px",
    overflow: "auto",
  },
  ".cm-note-embed-title": {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "2px 20px 4px 0",
    color: "var(--sat-text-secondary)",
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
  },
  ".cm-note-embed-title-label": {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-note-embed-open": {
    position: "absolute",
    top: "4px",
    right: "4px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "20px",
    height: "20px",
    padding: "0",
    border: "none",
    borderRadius: "var(--sat-radius-sm, 4px)",
    background: "transparent",
    color: "var(--sat-text-muted)",
    opacity: "0.65",
    cursor: "pointer",
    zIndex: "2",
  },
  ".cm-note-embed-open:hover, .cm-note-embed-open:focus-visible": {
    opacity: "1",
    backgroundColor: "var(--sat-surface-3)",
    color: "var(--sat-text-primary)",
  },
  ".cm-note-embed-body": {
    minHeight: "0",
  },
  ".cm-note-embed-body .cm-editor": {
    backgroundColor: "transparent",
  },
  ".cm-note-embed-body .cm-scroller": {
    overflow: "visible",
    fontFamily: "var(--sat-font-prose)",
  },
  ".cm-note-embed-body .cm-content": {
    padding: "0",
  },
  ".cm-note-embed-body .cm-gutters": {
    display: "none",
  },
  ".cm-note-embed-loading": {
    padding: "4px 0",
    color: "var(--sat-text-muted)",
    fontSize: "var(--sat-type-compact)",
  },
  ".cm-note-embed-fallback": {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    maxWidth: "100%",
    padding: "2px 8px",
    borderRadius: "var(--sat-radius-sm, 4px)",
    backgroundColor: "var(--sat-surface-3)",
    color: "var(--sat-text-muted)",
    fontSize: "var(--sat-type-compact)",
    cursor: "pointer",
  },
  ".cm-note-embed-fallback:hover, .cm-note-embed-fallback:focus-visible": {
    backgroundColor: "var(--sat-accent-primary)",
    color: "var(--sat-text-on-accent)",
  },
  ".cm-note-embed-fallback-label": {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-note-embed-fallback-reason": {
    opacity: "0.75",
    whiteSpace: "nowrap",
  },
});
