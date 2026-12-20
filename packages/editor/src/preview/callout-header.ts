import { EditorView, WidgetType } from "@codemirror/view";
import { createIconSvg } from "@workspace/ui/components/icons";
import { renderInlineText } from "../markdown/inline";
import { calloutTypeName, calloutTypeDef } from "./callout-data";
import { setCalloutFold } from "./callout-fold";

/**
 * The callout header is the only replaced line of a callout: body lines stay
 * real editor lines so every markdown construct (math, tables, mermaid,
 * embeds, nested callouts) renders through the normal pipeline.
 */
export class CalloutHeaderWidget extends WidgetType {
  constructor(
    private readonly type: string,
    private readonly title: string,
    /** The authored `+`/`-` marker; empty when the callout cannot fold. */
    private readonly fold: string,
    /** Whether the fold is currently applied (marker or chevron choice). */
    private readonly collapsed: boolean,
    /** Header line start — click target and fold-state key. */
    private readonly from: number,
  ) {
    super();
  }

  eq(other: CalloutHeaderWidget): boolean {
    return (
      other.type === this.type &&
      other.title === this.title &&
      other.fold === this.fold &&
      other.collapsed === this.collapsed &&
      other.from === this.from
    );
  }

  toDOM(view?: EditorView): HTMLElement {
    const typeName = calloutTypeName(this.type);

    const header = document.createElement("div");
    header.className = "cm-callout-header";
    header.setAttribute("data-callout", typeName);
    header.contentEditable = "false";

    const iconWrapper = document.createElement("span");
    iconWrapper.className = "cm-callout-icon";
    // Static geometry from the shared glyph registry (not user input).
    iconWrapper.replaceChildren(
      createIconSvg(calloutTypeDef(typeName).glyph, { stroke: 2 }) ??
        document.createDocumentFragment(),
    );
    header.appendChild(iconWrapper);

    const titleSpan = document.createElement("span");
    titleSpan.className = "cm-callout-title";
    // Obsidian parses the title as inline markdown (`**bold**`, `[[Note]]`,
    // `` `code` ``); the same static renderer as table cells does the work,
    // and `readingLinkHandler` opens its links.
    titleSpan.appendChild(renderInlineText(this.title));
    header.appendChild(titleSpan);

    // The marker is the whole story: no `+`/`-` means no fold affordance, as
    // in Obsidian. An authored fold keeps one chevron right after the title,
    // with no control parked at the card's far right.
    if (this.fold) {
      const foldBtn = document.createElement("span");
      foldBtn.className = this.collapsed
        ? "cm-callout-fold is-collapsed"
        : "cm-callout-fold";
      foldBtn.setAttribute("role", "button");
      foldBtn.setAttribute("aria-expanded", String(!this.collapsed));
      foldBtn.replaceChildren(
        createIconSvg("chevron-down", { stroke: 2 }) ??
          document.createDocumentFragment(),
      );
      foldBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!view) return;
        // View state only: the note keeps the authored marker (`is-collapsed`
        // is class-only in Obsidian).
        view.dispatch({
          effects: setCalloutFold.of({
            pos: this.from,
            collapsed: !this.collapsed,
          }),
        });
      });
      header.appendChild(foldBtn);
    }

    // Clicks outside the fold button drop the caret into the callout: the
    // header is a replaced line, so the browser cannot place it itself. Links
    // keep their own click handling.
    header.addEventListener("mousedown", (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".cm-callout-fold, a, .cm-table-link")) return;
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
