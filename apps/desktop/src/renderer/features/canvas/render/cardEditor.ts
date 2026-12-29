import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";

export interface CanvasCardEditorOptions {
  readonly initialText: string;
  readonly onChange?: (value: string) => void;
  readonly onCommit: (value: string) => void;
  readonly onCancel?: () => void;
}

export interface CanvasCardEditorHandle {
  focus(caret?: number): void;
  getValue(): string;
  destroy(): void;
}

const CANVAS_CARD_THEME = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "var(--sat-editor-font-size)",
    fontFamily: "var(--sat-font-sans)",
    color: "var(--sat-text-primary)",
    backgroundColor: "transparent",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-scroller": {
    padding: "16px 20px",
    fontFamily: "var(--sat-font-sans)",
    lineHeight: "var(--sat-editor-line-height)",
    overflowY: "auto",
    overflowX: "hidden",
    cursor: "inherit",
  },
  ".cm-content": {
    padding: "0",
    maxWidth: "none",
    marginInline: "0",
    caretColor: "var(--sat-editor-caret)",
    userSelect: "inherit",
  },
  ".cm-line": {
    padding: "0",
    maxWidth: "none",
  },
  ".cm-placeholder": {
    color: "var(--sat-text-faint)",
    fontStyle: "italic",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--sat-accent-fill)",
  },
});

function stripInlineMarkdown(text: string): string {
  return text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/`([^`]+)`/g, "$1")
    .replace(/(\*\*|__|~~|\*|_)(.*?)\1/g, "$2").trim();
}

export function renderCanvasCardPreview(container: HTMLElement, text: string): void {
  const preview = document.createElement("div");
  preview.className = "canvas-card-preview";
  preview.style.cssText = "width:100%;height:100%;padding:16px 20px;box-sizing:border-box;overflow:hidden;color:var(--sat-text-primary);font-family:var(--sat-font-sans);font-size:var(--sat-editor-font-size)";
  if (!text.trim()) {
    const empty = document.createElement("div");
    empty.className = "canvas-card-empty";
    empty.style.cssText = "color:var(--sat-text-faint);font-style:italic";
    empty.textContent = "Double-click to edit";
    preview.appendChild(empty);
    container.appendChild(preview);
    return;
  }
  for (const raw of text.split("\n").slice(0, 200)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const line = document.createElement("div");
    line.className = "canvas-text-line";
    line.style.cssText = "white-space:pre-wrap;overflow-wrap:break-word";
    let content = stripInlineMarkdown(trimmed);
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    const task = /^[-*+]\s+\[([ xX])\]\s+(.+)$/.exec(trimmed);
    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (heading) {
      line.classList.add("canvas-text-heading");
      line.style.fontWeight = "600";
      content = stripInlineMarkdown(heading[2] ?? "");
    } else if (task) {
      line.classList.add("canvas-text-task");
      content = `${task[1] === " " ? "☐" : "☑"} ${stripInlineMarkdown(task[2] ?? "")}`;
    } else if (bullet) {
      line.classList.add("canvas-text-bullet");
      content = `• ${stripInlineMarkdown(bullet[1] ?? "")}`;
    } else if (quote) {
      line.classList.add("canvas-text-quote");
      line.style.color = "var(--sat-text-muted)";
      content = `› ${stripInlineMarkdown(quote[1] ?? "")}`;
    }
    line.textContent = content;
    preview.appendChild(line);
  }
  container.appendChild(preview);
}

export function mountCanvasCardEditor(
  hostEl: HTMLElement,
  options: CanvasCardEditorOptions,
): CanvasCardEditorHandle {
  let view: EditorView | null = null;
  let settled = false;
  let destroyed = false;

  const readValue = (): string => (view ? view.state.doc.toString() : options.initialText);

  const commit = (): void => {
    if (settled || destroyed) return;
    settled = true;
    options.onCommit(readValue());
  };

  const editKeymap = Prec.highest(
    keymap.of([
      {
        key: "Escape",
        run: () => {
          commit();
          return true;
        },
      },
      {
        key: "Mod-Enter",
        run: () => {
          commit();
          return true;
        },
      },
    ]),
  );

  const updateListener = EditorView.updateListener.of((update) => {
    if (update.docChanged) options.onChange?.(update.state.doc.toString());
  });

  const state = EditorState.create({
    doc: options.initialText,
    extensions: [
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      editKeymap,
      EditorView.lineWrapping,
      updateListener,
      CANVAS_CARD_THEME,
    ],
  });

  view = new EditorView({ state, parent: hostEl });

  const onFocusOut = (event: Event): void => {
    const related = (event as FocusEvent).relatedTarget as Node | null;
    if (related && hostEl.contains(related)) return;
    commit();
  };
  const onKeyDown = (event: Event): void => {
    const keyEvent = event as KeyboardEvent;
    keyEvent.stopPropagation();
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      commit();
    } else if ((keyEvent.ctrlKey || keyEvent.metaKey) && keyEvent.key === "Enter") {
      keyEvent.preventDefault();
      commit();
    }
  };
  const stopBubble = (event: Event): void => {
    event.stopPropagation();
  };

  hostEl.addEventListener("focusout", onFocusOut);
  hostEl.addEventListener("keydown", onKeyDown);
  hostEl.addEventListener("pointerdown", stopBubble);
  hostEl.addEventListener("wheel", stopBubble);

  return {
    focus(caret?: number) {
      if (destroyed || !view) return;
      view.focus();
      const length = view.state.doc.length;
      const raw = typeof caret === "number" && Number.isFinite(caret) ? Math.trunc(caret) : length;
      const pos = Math.max(0, Math.min(length, raw));
      view.dispatch({ selection: { anchor: pos, head: pos } });
    },
    getValue() {
      return readValue();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      hostEl.removeEventListener("focusout", onFocusOut);
      hostEl.removeEventListener("keydown", onKeyDown);
      hostEl.removeEventListener("pointerdown", stopBubble);
      hostEl.removeEventListener("wheel", stopBubble);
      if (!settled) {
        settled = true;
        options.onCancel?.();
      }
      view?.destroy();
      view = null;
    },
  };
}
