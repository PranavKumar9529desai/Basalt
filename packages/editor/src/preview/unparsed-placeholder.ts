import { WidgetType } from "@codemirror/view";

/** Fixed-height stand-in for a reading-mode window the parser has not reached
 *  yet. It replaces (never hides editable) text only in reading mode; the
 *  field rebuilds when the background parse grows the tree. */
class UnparsedPlaceholderWidget extends WidgetType {
  constructor(private readonly lines: number) {
    super();
  }

  eq(other: UnparsedPlaceholderWidget): boolean {
    return other.lines === this.lines;
  }

  toDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = "cm-unparsed-placeholder is-loading";
    el.setAttribute("aria-hidden", "true");
    // ~1.6em per line: close enough to reserve scroll height until the parse
    // catches up; exact text metrics are not available before layout.
    el.style.height = `${Math.max(24, this.lines * 26)}px`;
    return el;
  }

  get estimatedHeight(): number {
    return Math.max(24, this.lines * 26);
  }
}

export function unparsedPlaceholder(lines: number): WidgetType {
  return new UnparsedPlaceholderWidget(lines);
}
