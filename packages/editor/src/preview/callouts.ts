import { EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { DecorationCollector, DecorationContext } from "./types";
import { CALLOUT_ALIASES, CALLOUT_COLORS, CALLOUT_ICONS } from "./callout-data";

const CALLOUT_RE = /^>\s*\[!([a-zA-Z]+)\]([+-]?)(?:\s+(.*))?$/;

export const CALLOUTS_THEME = EditorView.baseTheme({
  ".cm-live-callout": {
    paddingLeft: "16px",
    paddingRight: "16px",
  },
  ".cm-callout-header": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px 16px",
    borderRadius: "var(--sat-radius-md, 6px) var(--sat-radius-md, 6px) 0 0",
    fontWeight: "600",
    fontSize: "0.9rem",
    userSelect: "none",
    cursor: "default",
  },
  ".cm-callout-header svg": {
    flexShrink: "0",
  },
  ".cm-callout-fold": {
    display: "inline-flex",
    alignItems: "center",
    marginLeft: "auto",
    opacity: "0.7",
    cursor: "pointer",
    fontSize: "0.85rem",
    transition: "opacity 120ms ease",
  },
  ".cm-callout-fold:hover": {
    opacity: "1",
  },
  ".cm-line.cm-live-callout-note": {
    borderLeft:
      "4px solid var(--sat-callout-note-border, var(--sat-accent-primary))",
    backgroundColor:
      "var(--sat-callout-note-bg, color-mix(in srgb, var(--sat-accent-primary) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-abstract": {
    borderLeft:
      "4px solid var(--sat-callout-abstract-border, var(--sat-state-info))",
    backgroundColor:
      "var(--sat-callout-abstract-bg, color-mix(in srgb, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-info": {
    borderLeft:
      "4px solid var(--sat-callout-info-border, var(--sat-state-info))",
    backgroundColor:
      "var(--sat-callout-info-bg, color-mix(in srgb, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-todo": {
    borderLeft:
      "4px solid var(--sat-callout-todo-border, var(--sat-state-info))",
    backgroundColor:
      "var(--sat-callout-todo-bg, color-mix(in srgb, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-tip": {
    borderLeft:
      "4px solid var(--sat-callout-tip-border, var(--sat-state-info))",
    backgroundColor:
      "var(--sat-callout-tip-bg, color-mix(in srgb, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-success": {
    borderLeft:
      "4px solid var(--sat-callout-success-border, var(--sat-state-success))",
    backgroundColor:
      "var(--sat-callout-success-bg, color-mix(in srgb, var(--sat-state-success) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-question": {
    borderLeft:
      "4px solid var(--sat-callout-question-border, var(--sat-state-warning))",
    backgroundColor:
      "var(--sat-callout-question-bg, color-mix(in srgb, var(--sat-state-warning) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-warning": {
    borderLeft:
      "4px solid var(--sat-callout-warning-border, var(--sat-state-warning))",
    backgroundColor:
      "var(--sat-callout-warning-bg, color-mix(in srgb, var(--sat-state-warning) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-failure": {
    borderLeft:
      "4px solid var(--sat-callout-failure-border, var(--sat-state-danger))",
    backgroundColor:
      "var(--sat-callout-failure-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-danger": {
    borderLeft:
      "4px solid var(--sat-callout-danger-border, var(--sat-state-danger))",
    backgroundColor:
      "var(--sat-callout-danger-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-bug": {
    borderLeft:
      "4px solid var(--sat-callout-bug-border, var(--sat-state-danger))",
    backgroundColor:
      "var(--sat-callout-bug-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-example": {
    borderLeft:
      "4px solid var(--sat-callout-example-border, var(--sat-accent-strong, var(--sat-accent-primary)))",
    backgroundColor:
      "var(--sat-callout-example-bg, color-mix(in srgb, var(--sat-accent-strong, var(--sat-accent-primary)) 10%, transparent))",
  },
  ".cm-line.cm-live-callout-quote": {
    borderLeft:
      "4px solid var(--sat-callout-quote-border, var(--sat-text-muted))",
    backgroundColor:
      "var(--sat-callout-quote-bg, color-mix(in srgb, var(--sat-text-muted) 10%, transparent))",
  },
});

export class CalloutHeaderWidget extends WidgetType {
  constructor(
    private readonly type: string,
    private readonly title: string,
    private readonly fold: string,
  ) {
    super();
  }

  eq(other: CalloutHeaderWidget) {
    return (
      other.type === this.type &&
      other.title === this.title &&
      other.fold === this.fold
    );
  }

  toDOM(view: EditorView) {
    const canonical = CALLOUT_ALIASES[this.type.toLowerCase()] ?? "note";
    const icon = CALLOUT_ICONS[canonical] ?? CALLOUT_ICONS.note;
    const colors = CALLOUT_COLORS[canonical] ?? CALLOUT_COLORS.note;

    const header = document.createElement("div");
    header.className = "cm-callout-header";
    header.style.backgroundColor = colors.bg;
    header.style.borderLeft = `4px solid ${colors.border}`;
    header.style.borderTopLeftRadius = "var(--sat-radius-md, 6px)";
    header.style.borderTopRightRadius = "var(--sat-radius-md, 6px)";

    const iconWrapper = document.createElement("span");
    iconWrapper.style.color = colors.icon;
    iconWrapper.style.display = "flex";
    iconWrapper.style.alignItems = "center";
    iconWrapper.innerHTML = icon;
    header.appendChild(iconWrapper);

    const titleSpan = document.createElement("span");
    titleSpan.style.color = colors.border;
    titleSpan.style.fontWeight = "600";
    titleSpan.textContent =
      this.title || canonical.charAt(0).toUpperCase() + canonical.slice(1);
    header.appendChild(titleSpan);

    if (this.fold !== "") {
      const foldBtn = document.createElement("span");
      foldBtn.className = "cm-callout-fold";
      foldBtn.style.color = colors.icon;
      foldBtn.textContent = this.fold === "+" ? "▾" : "▸";
      foldBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          const pos = view.posAtDOM(header);
          const line = view.state.doc.lineAt(pos);
          const match = CALLOUT_RE.exec(line.text);
          if (match) {
            const newFold = this.fold === "+" ? "-" : "+";
            const newHeader = line.text.replace(
              CALLOUT_RE,
              (_m: string, t: string, _f: string, title?: string) => {
                return `> [!${t}]${newFold}${title ? ` ${title}` : ""}`;
              },
            );
            view.dispatch({
              changes: { from: line.from, to: line.to, insert: newHeader },
            });
          }
        } catch {
          // View position lookup fallback
        }
      });
      header.appendChild(foldBtn);
    }

    header.contentEditable = "false";
    return header;
  }

  ignoreEvent() {
    return true;
  }
}

export function handleCalloutNode(
  node: SyntaxNodeRef,
  ctx: DecorationContext,
  collector: DecorationCollector,
): boolean {
  if (node.type.name !== "Blockquote") return false;

  const doc = ctx.state.doc;
  const firstLine = doc.lineAt(node.from);
  const match = CALLOUT_RE.exec(firstLine.text);
  if (!match) return false;

  const rawType = match[1];
  const fold = match[2] ?? "";
  const title = match[3] ?? "";
  const canonical = CALLOUT_ALIASES[rawType.toLowerCase()] ?? "note";

  const hasCursor =
    ctx.headPos >= firstLine.from && ctx.headPos <= firstLine.to;
  const endLine = doc.lineAt(node.to);

  let line = firstLine;
  while (line.number <= endLine.number) {
    if (hasCursor || line.number !== firstLine.number) {
      collector.addLineClass(line.from, "cm-live-callout");
      collector.addLineClass(line.from, `cm-live-callout-${canonical}`);
    }
    if (line.number >= endLine.number || line.to >= doc.length) break;
    line = doc.lineAt(line.to + 1);
  }

  if (!hasCursor) {
    collector.addReplace(
      firstLine.from,
      firstLine.to,
      new CalloutHeaderWidget(rawType, title, fold),
    );
  }

  return true;
}
