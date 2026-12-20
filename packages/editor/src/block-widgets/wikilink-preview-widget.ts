import type { BlockSource, BlockWidgetSpec } from "./contract";
import type { BlockHost } from "./contract";
import { parseWikiLinkTarget } from "../syntax/wiki-target";

function paintLink(
  el: HTMLElement,
  source: BlockSource,
  host: BlockHost,
): void {
  const inner =
    source.text.startsWith("[[") && source.text.endsWith("]]")
      ? source.text.slice(2, -2)
      : source.text;
  const target = parseWikiLinkTarget(inner);
  const pipe = inner.indexOf("|");
  const alias = pipe > 0 ? inner.slice(pipe + 1) : "";
  const display = alias.trim().length > 0 ? alias : inner;
  const kind = target?.path ? host.linkTargetKind?.(target.path) : undefined;
  el.className =
    kind === "folder"
      ? "cm-live-wikilink cm-live-wikilink-folder cm-beside-source-wikilink"
      : "cm-live-wikilink cm-beside-source-wikilink";
  el.textContent = display;
  if (target?.path) el.dataset.linkTarget = target.path;
  else delete el.dataset.linkTarget;
  if (target?.subpath) el.dataset.linkSubpath = target.subpath;
  else delete el.dataset.linkSubpath;
  if (kind && kind !== "unresolved") el.dataset.linkType = kind;
  else delete el.dataset.linkType;
}

/** Plain `[[Note]]` links keep their normal inline source/rendering; when the
 *  caret reveals the raw source, the same rendered link mounts below the line
 *  through the beside-source preview path. */
export const wikilinkPreviewSpec: BlockWidgetSpec<null> = {
  id: "wikilink-preview",
  claim: (probe) => probe.node === "WikiLink" && !probe.info.startsWith("!"),
  span: (source) => ({ from: source.from, to: source.to }),
  besideSourceOnly: true,
  previewWhileEditing: true,
  contentSpan: (source) => ({ from: source.from, to: source.to }),
  events: "own",
  height: () => -1,
  mount: (source, ui) => {
    const el = document.createElement("span");
    el.setAttribute("aria-hidden", "true");
    paintLink(el, source, ui.host);
    return {
      el,
      update(next, nextUi) {
        paintLink(el, next, nextUi.host);
      },
    };
  },
};
