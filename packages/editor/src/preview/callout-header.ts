import { EditorView, WidgetType } from "@codemirror/view";
import { CALLOUT_ALIASES, CALLOUT_ICONS, CALLOUT_RE } from "./callout-data";

/**
 * The callout header is the only replaced line of a callout: body lines stay
 * real editor lines so every markdown construct (math, tables, mermaid,
 * embeds, nested callouts) renders through the normal pipeline.
 */
export class CalloutHeaderWidget extends WidgetType {
  constructor(
    private readonly type: string,
    private readonly title: string,
    private readonly fold: string,
    /** Header line start — click target for entering the callout. */
    private readonly from: number,
  ) {
    super();
  }

  eq(other: CalloutHeaderWidget): boolean {
    return (
      other.type === this.type &&
      other.title === this.title &&
      other.fold === this.fold &&
      other.from === this.from
    );
  }

  toDOM(view?: EditorView): HTMLElement {
    const canonical = CALLOUT_ALIASES[this.type.toLowerCase()] ?? "note";
    const icon = CALLOUT_ICONS[canonical] ?? CALLOUT_ICONS.note;

    const header = document.createElement("div");
    header.className = "cm-callout-header";
    header.setAttribute("data-callout", canonical);
    header.contentEditable = "false";

    const iconWrapper = document.createElement("span");
    iconWrapper.className = "cm-callout-icon";
    // Icon strings are static constants from callout-data.ts, not user input.
    iconWrapper.innerHTML = icon;
    header.appendChild(iconWrapper);

    const titleSpan = document.createElement("span");
    titleSpan.className = "cm-callout-title";
    titleSpan.textContent =
      this.title || canonical.charAt(0).toUpperCase() + canonical.slice(1);
    header.appendChild(titleSpan);

    // A callout without a marker behaves as expanded (`+`). The control is the
    // callout's only fold affordance, so it always exists.
    const expanded = this.fold !== "-";
    const foldBtn = document.createElement("span");
    foldBtn.className = "cm-callout-fold";
    foldBtn.textContent = expanded ? "▾" : "▸";
    foldBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!view) return;
      const line = view.state.doc.lineAt(this.from);
      const headerText = view.state.doc.sliceString(this.from, line.to);
      const match = CALLOUT_RE.exec(headerText);
      if (!match) return;
      const nextFold = expanded ? "-" : "+";
      const nextHeader = headerText.replace(
        CALLOUT_RE,
        (_m: string, type: string, _fold: string, title?: string) =>
          `> [!${type}]${nextFold}${title ? ` ${title}` : ""}`,
      );
      view.dispatch({
        changes: { from: this.from, to: line.to, insert: nextHeader },
      });
    });
    header.appendChild(foldBtn);

    // Clicks outside the fold button drop the caret into the callout: the
    // header is a replaced line, so the browser cannot place it itself.
    header.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement | null)?.closest(".cm-callout-fold")) return;
      if (!view) return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });

    return header;
  }

  ignoreEvent(): boolean {
    return true;
  }
}
