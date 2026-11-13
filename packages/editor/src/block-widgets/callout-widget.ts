import type { BlockWidgetSpec } from "./registry";
import { CALLOUT_ALIASES, CALLOUT_ICONS } from "../preview/callout-data";
import { renderCalloutBodyMarkdown } from "./callout-render";

export const CALLOUT_RE = /^>\s*\[!([a-zA-Z]+)\]([+-]?)(?:\s+(.*))?$/;

interface CalloutHeader {
  type: string;
  title: string;
  fold: string;
  /** Body lines with the leading `>` quote marker stripped. */
  bodyText: string;
}

function parseHeader(text: string): CalloutHeader | null {
  const lines = text.split("\n");
  const match = CALLOUT_RE.exec(lines[0] ?? "");
  if (!match) return null;
  return {
    type: match[1],
    fold: match[2] ?? "",
    title: match[3] ?? "",
    bodyText: lines
      .slice(1)
      .map((line) => line.replace(/^>\s?/, ""))
      .join("\n"),
  };
}

export const calloutBlockSpec: BlockWidgetSpec = {
  id: "callout",
  claim: (probe) => probe.node === "Blockquote" && CALLOUT_RE.test(probe.info),
  span: (source) => ({ from: source.from, to: source.to }),
  height: (source) => {
    const header = parseHeader(source.text);
    if (!header) return 56;
    if (header.fold === "-") return 36;
    const lines = header.bodyText ? header.bodyText.split("\n").length : 1;
    return Math.max(56, 36 + lines * 24);
  },
  events: "editor",
  mount: (source, ui) => {
    const header = parseHeader(source.text) ?? {
      type: "note",
      title: "",
      fold: "",
      bodyText: "",
    };
    const canonical = CALLOUT_ALIASES[header.type.toLowerCase()] ?? "note";
    const icon = CALLOUT_ICONS[canonical] ?? CALLOUT_ICONS.note;

    // The element a block widget returns IS the element CM6 measures, and
    // HeightMap reads border-box heights: a vertical margin here is invisible
    // to `posAtCoords`/`moveVertically` and desyncs the caret. The transparent
    // rhythm therefore lives on this root as padding; the painted box keeps its
    // own padding and no margin. See packages/editor/README.md "Block widget
    // geometry".
    const root = document.createElement("div");
    root.className = "cm-callout-root";

    const container = document.createElement("div");
    container.className = `cm-callout callout callout-${canonical}`;
    container.setAttribute("data-callout", canonical);

    // Initial collapse state if specified as `> [!NOTE]-`
    if (header.fold === "-") {
      container.classList.add("is-collapsed");
    }

    const titleRow = document.createElement("div");
    titleRow.className = "callout-title";

    const iconEl = document.createElement("div");
    iconEl.className = "callout-icon";
    iconEl.innerHTML = icon;
    titleRow.appendChild(iconEl);

    const titleEl = document.createElement("div");
    titleEl.className = "callout-title-inner";
    titleEl.textContent =
      header.title || canonical.charAt(0).toUpperCase() + canonical.slice(1);
    titleRow.appendChild(titleEl);

    if (header.fold !== "") {
      const foldEl = document.createElement("div");
      foldEl.className = "callout-fold";
      foldEl.innerHTML = `<svg class="svg-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
      foldEl.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        container.classList.toggle("is-collapsed");
      });
      titleRow.appendChild(foldEl);
    }

    container.appendChild(titleRow);

    // Rendered content container
    const content = renderCalloutBodyMarkdown(
      header.bodyText,
      () => ui.reveal(),
      // Folder links inside a callout get the same styling as the editor's —
      // one resolver (the host's link-identity table) for every surface.
      ui.host.linkTargetKind,
    );
    container.appendChild(content);

    // Clicking anywhere in the callout — including the root's rhythm padding —
    // reveals the editable raw lines by positioning the caret inside.
    root.addEventListener("mousedown", (e) => {
      const target = e.target as HTMLElement;
      if (target.closest(".callout-fold, a, button, input")) return;
      e.preventDefault();
      ui.reveal();
    });

    root.appendChild(container);
    return { el: root };
  },
};
