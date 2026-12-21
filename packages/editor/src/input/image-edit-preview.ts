/**
 * Floating height-reserved preview for active `"image"` edit sessions
 * (ADR-0146, matching Obsidian's `V3` spacer + `cm-image-reveal-tooltip`).
 *
 * Keeps the document height locked via an invisible spacer while the user edits
 * `|width` digits, and floats the live `<img>` directly below the raw token in
 * a `pointer-events: none` CodeMirror tooltip with a 250 ms dimension debounce.
 */
import { StateField, type EditorState, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  showTooltip,
  type DecorationSet,
  type Tooltip,
  type TooltipView,
} from "@codemirror/view";
import { resolveAssetFacet } from "../facets";
import {
  editSessionField,
  setEditSession,
  type EditSession,
} from "../preview/edit-session";
import { renderModeFacet } from "../preview/render-mode";
import { parseWikiLinkTarget } from "../syntax/wiki-target";
import { MARKDOWN_IMAGE_RE, parseEmbedDimensions } from "./embed-utils";

const RESIZE_DEBOUNCE_MS = 250;
const ABSOLUTE_MEDIA_RE = /^(data:|asset:\/\/|file:\/\/)/i;
const REMOTE_RE = /^https?:\/\//i;

interface ParsedImageEdit {
  readonly url: string;
  readonly alt: string;
  readonly width?: number;
  readonly height?: number;
}

function parseImageEditToken(
  state: EditorState,
  session: EditSession,
): ParsedImageEdit | null {
  if (session.from < 0 || session.to > state.doc.length || session.from >= session.to) {
    return null;
  }
  const raw = state.doc.sliceString(session.from, session.to);
  let target = "";
  let suffix = "";
  if (raw.startsWith("![[") && raw.endsWith("]]")) {
    const inner = raw.slice(3, -2);
    const pipe = inner.indexOf("|");
    target = parseWikiLinkTarget(inner)?.path ?? "";
    suffix = pipe === -1 ? "" : inner.slice(pipe + 1);
  } else {
    const md = raw.match(MARKDOWN_IMAGE_RE);
    if (!md) return null;
    target = md[2] ?? "";
    suffix = md[1] ?? "";
  }
  if (!target || REMOTE_RE.test(target)) return null;
  const resolved = ABSOLUTE_MEDIA_RE.test(target)
    ? target
    : state.facet(resolveAssetFacet)?.(target) ?? null;
  if (!resolved) return null;
  const dims = parseEmbedDimensions(suffix);
  return {
    url: resolved,
    alt: dims.alt ?? "",
    width: dims.width,
    height: dims.height,
  };
}

class ImageRevealSpacerWidget extends WidgetType {
  constructor(
    private readonly height: number,
    private readonly block: boolean,
  ) {
    super();
  }

  eq(other: ImageRevealSpacerWidget): boolean {
    return other.height === this.height && other.block === this.block;
  }

  toDOM(): HTMLElement {
    const el = document.createElement(this.block ? "div" : "span");
    el.className = this.block
      ? "cm-image-reveal-gap"
      : "cm-image-reveal-spacer";
    el.setAttribute("aria-hidden", "true");
    el.style.height = `${Math.max(0, Math.round(this.height))}px`;
    return el;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildSpacerDecorations(state: EditorState): DecorationSet {
  if (state.facet(renderModeFacet) !== "live") return Decoration.none;
  const session = state.field(editSessionField, false);
  if (!session || session.kind !== "image" || !session.reservedHeight) {
    return Decoration.none;
  }
  if (session.from < 0 || session.to > state.doc.length) return Decoration.none;
  const line = state.doc.lineAt(session.from);
  const standalone =
    session.to <= line.to &&
    line.text.slice(0, session.from - line.from).trim() === "" &&
    line.text.slice(Math.min(session.to, line.to) - line.from).trim() === "";
  if (standalone) {
    const textRowHeight = session.textRowHeight ?? 24;
    const gap = Math.max(0, session.reservedHeight - textRowHeight);
    if (gap <= 0) return Decoration.none;
    return Decoration.set([
      Decoration.widget({
        widget: new ImageRevealSpacerWidget(gap, true),
        side: 1,
        block: true,
      }).range(line.to),
    ]);
  }
  return Decoration.set([
    Decoration.widget({
      widget: new ImageRevealSpacerWidget(session.reservedHeight, false),
      side: -1,
    }).range(session.from),
  ]);
}

const imageRevealSpacerField = StateField.define<DecorationSet>({
  create: buildSpacerDecorations,
  update(value, tr) {
    if (
      tr.docChanged ||
      tr.effects.some((effect) => effect.is(setEditSession)) ||
      tr.startState.field(editSessionField, false) !==
        tr.state.field(editSessionField, false)
    ) {
      return buildSpacerDecorations(tr.state);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function applyImageAttrs(
  img: HTMLImageElement,
  parsed: ParsedImageEdit,
): void {
  if (parsed.alt) img.alt = parsed.alt;
  else img.removeAttribute("alt");
  if (parsed.width) img.setAttribute("width", String(parsed.width));
  else img.removeAttribute("width");
  if (parsed.height) img.setAttribute("height", String(parsed.height));
  else img.removeAttribute("height");
}

function createImagePreviewTooltipView(
  view: EditorView,
  _session: EditSession,
  initial: ParsedImageEdit,
): TooltipView {
  const dom = document.createElement("div");
  dom.className = "cm-image-reveal-tooltip";

  const img = document.createElement("img");
  img.style.maxWidth = `${view.contentDOM.offsetWidth || 640}px`;
  applyImageAttrs(img, initial);
  dom.appendChild(img);

  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleResize = (parsed: ParsedImageEdit) => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      applyImageAttrs(img, parsed);
    }, RESIZE_DEBOUNCE_MS);
  };

  const captureReservedHeight = () => {
    const height = img.offsetHeight;
    if (height <= 0) return;
    const current = view.state.field(editSessionField, false);
    if (current && current.kind === "image" && !current.reservedHeight) {
      view.dispatch({
        effects: setEditSession.of({
          ...current,
          reservedHeight: height,
          textRowHeight: current.textRowHeight ?? view.defaultLineHeight,
        }),
      });
    }
  };
  img.addEventListener("load", captureReservedHeight, { once: true });
  img.src = initial.url;

  return {
    dom,
    mount() {
      if (img.complete) captureReservedHeight();
    },
    update(update) {
      if (update.geometryChanged) {
        img.style.maxWidth = `${update.view.contentDOM.offsetWidth || 640}px`;
      }
      if (!update.docChanged) return;
      const active = update.state.field(editSessionField, false);
      if (!active || active.kind !== "image") return;
      const parsed = parseImageEditToken(update.state, active);
      if (!parsed) return;
      if (parsed.url !== img.getAttribute("src")) {
        img.src = parsed.url;
      }
      scheduleResize(parsed);
    },
    getCoords(pos) {
      const coords = view.coordsAtPos(pos);
      if (coords) {
        return {
          left: coords.left,
          right: coords.left,
          top: coords.top,
          bottom: coords.bottom,
        };
      }
      const fallbackTop = view.documentTop + view.lineBlockAt(pos).top;
      return {
        left: view.contentDOM.getBoundingClientRect().left,
        right: view.contentDOM.getBoundingClientRect().left,
        top: fallbackTop,
        bottom: fallbackTop + view.defaultLineHeight,
      };
    },
    destroy() {
      if (resizeTimer) clearTimeout(resizeTimer);
      img.removeEventListener("load", captureReservedHeight);
    },
    overlap: false,
  };
}

const imageRevealTooltipField = StateField.define<Tooltip | null>({
  create: () => null,
  update(current, tr) {
    if (tr.state.facet(renderModeFacet) !== "live") return null;
    const session = tr.state.field(editSessionField, false);
    if (!session || session.kind !== "image") return null;
    const parsed = parseImageEditToken(tr.state, session);
    if (!parsed) return null;
    if (current && current.pos === session.from) return current;
    return {
      pos: session.from,
      above: false,
      strictSide: true,
      arrow: false,
      clip: false,
      create: (view) => createImagePreviewTooltipView(view, session, parsed),
    };
  },
  provide: (field) =>
    showTooltip.compute([field], (state) => state.field(field)),
});

const IMAGE_EDIT_PREVIEW_THEME = EditorView.baseTheme({
  ".cm-image-reveal-gap": {
    display: "block",
    width: "0",
    pointerEvents: "none",
  },
  ".cm-image-reveal-spacer": {
    display: "inline-block",
    width: "0",
    verticalAlign: "top",
    pointerEvents: "none",
  },
  ".cm-tooltip.cm-image-reveal-tooltip": {
    pointerEvents: "none",
    background: "transparent",
    border: "none",
    padding: "0",
    boxShadow: "none",
    zIndex: "30",
  },
  ".cm-tooltip.cm-image-reveal-tooltip img": {
    display: "block",
    maxHeight: "70vh",
    objectFit: "contain",
    borderRadius: "var(--sat-radius-md, 8px)",
    boxShadow: "var(--sat-shadow-md)",
    opacity: "0.95",
  },
});

export const imageEditPreviewExtension: Extension = [
  imageRevealSpacerField,
  imageRevealTooltipField,
  IMAGE_EDIT_PREVIEW_THEME,
];
