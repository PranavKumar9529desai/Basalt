import type { EditorState } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { BlockWidgetEnv, BlockWidgetSpec } from "./registry";
import { CALLOUT_ALIASES, CALLOUT_ICONS } from "../preview/callout-data";
import { linkTargetKindFacet, type LinkTargetKind } from "../facets";
import { renderCalloutBodyMarkdown } from "./callout-render";
import { rebuildStats } from "../perf/rebuild-stats";

export const CALLOUT_RE = /^>\s*\[!([a-zA-Z]+)\]([+-]?)(?:\s+(.*))?$/;

export interface CalloutModel {
  type: string;
  title: string;
  fold: string;
  bodyText: string;
  raw: string;
  active: boolean;
  from: number;
  to: number;
}

export class CalloutBlockWidget extends WidgetType {
  constructor(
    private readonly model: CalloutModel,
    /** Link classifier read from the state at build time — `toDOM` only gets a
     *  view, and the facet lives on the state. */
    private readonly resolveKind?: (target: string) => LinkTargetKind,
  ) {
    super();
  }

  get estimatedHeight(): number {
    if (this.model.fold === "-") return 36;
    const lines = this.model.bodyText
      ? this.model.bodyText.split("\n").length
      : 1;
    return Math.max(56, 36 + lines * 24);
  }

  eq(other: CalloutBlockWidget): boolean {
    return (
      other.model.type === this.model.type &&
      other.model.title === this.model.title &&
      other.model.fold === this.model.fold &&
      other.model.bodyText === this.model.bodyText &&
      other.model.from === this.model.from &&
      other.model.to === this.model.to
    );
  }

  toDOM(view: EditorView): HTMLElement {
    rebuildStats.toDom += 1;
    const canonical = CALLOUT_ALIASES[this.model.type.toLowerCase()] ?? "note";
    const icon = CALLOUT_ICONS[canonical] ?? CALLOUT_ICONS.note;

    const container = document.createElement("div");
    container.className = `cm-callout callout callout-${canonical}`;
    container.setAttribute("data-callout", canonical);

    // Initial collapse state if specified as `> [!NOTE]-`
    if (this.model.fold === "-") {
      container.classList.add("is-collapsed");
    }

    // Title / Header
    const header = document.createElement("div");
    header.className = "callout-title";

    const iconEl = document.createElement("div");
    iconEl.className = "callout-icon";
    iconEl.innerHTML = icon;
    header.appendChild(iconEl);

    const titleEl = document.createElement("div");
    titleEl.className = "callout-title-inner";
    titleEl.textContent =
      this.model.title ||
      canonical.charAt(0).toUpperCase() + canonical.slice(1);
    header.appendChild(titleEl);

    if (this.model.fold !== "") {
      const foldEl = document.createElement("div");
      foldEl.className = "callout-fold";
      foldEl.innerHTML = `<svg class="svg-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
      foldEl.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        container.classList.toggle("is-collapsed");
      });
      header.appendChild(foldEl);
    }

    container.appendChild(header);

    // Rendered content container
    const content = renderCalloutBodyMarkdown(
      this.model.bodyText,
      (_target) => {
        view.dispatch({
          selection: { anchor: Math.min(this.model.from + 1, this.model.to) },
          scrollIntoView: true,
        });
        view.focus();
      },
      // Folder links inside a callout get the same styling as the editor's —
      // one resolver (the host's link-identity table) for every surface.
      this.resolveKind,
    );
    container.appendChild(content);

    // Clicking anywhere in the callout (except interactive links/buttons)
    // reveals the editable raw lines by positioning the caret inside.
    container.addEventListener("mousedown", (e) => {
      const target = e.target as HTMLElement;
      if (target.closest(".callout-fold, a, button, input")) {
        return;
      }
      e.preventDefault();
      view.dispatch({
        selection: { anchor: Math.min(this.model.from + 1, this.model.to) },
        scrollIntoView: true,
      });
      view.focus();
    });

    return container;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

const matches = (node: SyntaxNodeRef): boolean =>
  node.type.name === "Blockquote";

const parse = (
  node: SyntaxNodeRef,
  env: BlockWidgetEnv,
): CalloutModel | null => {
  const firstLine = env.lineAt(node.from).text;
  const match = CALLOUT_RE.exec(firstLine);
  if (!match) return null;

  const headLine = env.lineAt(env.headPos).number;
  const blockFromLine = env.lineAt(node.from).number;
  const blockToLine = env.lineAt(node.to).number;

  const active =
    env.renderMode === "live" &&
    headLine >= blockFromLine &&
    headLine <= blockToLine;

  const raw = env.text(node.from, node.to);
  const lines = raw.split("\n");
  const rawType = match[1];
  const fold = match[2] ?? "";
  const title = match[3] ?? "";

  const bodyLines = lines.slice(1).map((line) => line.replace(/^>\s?/, ""));
  const bodyText = bodyLines.join("\n");

  return {
    type: rawType,
    title,
    fold,
    bodyText,
    raw,
    active,
    from: node.from,
    to: node.to,
  };
};

const span = (model: CalloutModel): { from: number; to: number } => ({
  from: model.from,
  to: model.to,
});

const render = (
  model: CalloutModel,
  state: EditorState,
): CalloutBlockWidget | null => {
  if (model.active) return null;
  return new CalloutBlockWidget(model, state.facet(linkTargetKindFacet));
};

export const calloutBlockSpec: BlockWidgetSpec<CalloutModel> = {
  id: "callout",
  matches,
  parse,
  render,
  span,
};
