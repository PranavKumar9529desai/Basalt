import type { EditorView } from "@codemirror/view";

/**
 * Scroller-injected inline title, structured like Obsidian's `.cm-sizer`.
 *
 * CodeMirror requires `.cm-content` (and the gutter DOM it creates itself) to
 * stay **direct children** of `.cm-scroller`: `EditorView`'s gutter plugin
 * calls `scrollDOM.insertBefore(gutters, view.contentDOM)` whenever the view
 * state is swapped (`setState`), and throws `NotFoundError` if the content was
 * moved into a wrapper. An earlier version reparented content + gutters into a
 * `.basalt-cm-content-container`; every tab switch then crashed the gutter
 * plugin and line numbers never rendered.
 *
 * So we keep CM's children untouched and lay the scroller out as a CSS grid:
 * the title slot spans the full row, the gutter occupies column 1, and the
 * content column 2. `.basalt-cm-sizer` is only the title's box.
 *
 * The caller mounts its own React root into `slot` and owns its lifecycle;
 * this helper owns only the DOM insertion and the layout flag.
 */
const SIZER_CLASS = "basalt-cm-sizer";
const GUTTER_WIDTH_PROP = "--sat-gutter-width";
const HAS_GUTTER_CLASS = "basalt-has-gutter";

export function attachScrollHeader(
  view: EditorView,
  slot: HTMLElement,
): () => void {
  const scrollDOM = view.scrollDOM;
  slot.classList.add("cm-scroller-title");
  slot.setAttribute("data-basalt-title-slot", "true");

  const editorDom = view.dom;
  const hadTitle = editorDom.hasAttribute("data-basalt-title");
  editorDom.setAttribute("data-basalt-title", "true");

  // Idempotent for repeated attach calls: reuse the sizer this helper made.
  let sizer = scrollDOM.querySelector<HTMLElement>(
    `:scope > .${SIZER_CLASS}`,
  );
  if (!sizer) {
    sizer = document.createElement("div");
    sizer.className = SIZER_CLASS;
    scrollDOM.prepend(sizer);
  }
  sizer.appendChild(slot);

  // Publish the live gutter width so the properties block can break out of
  // the content column to the sizer's left edge (Obsidian aligns metadata
  // with the title, not with indented body lines). The variable and the
  // flag live on the scroller: the properties block is a descendant of
  // `.cm-content`, which is a *sibling* of the sizer.
  let resizeObserver: ResizeObserver | null = null;
  let observedGutter: Element | null = null;
  const syncGutter = () => {
    const gutter = scrollDOM.querySelector<HTMLElement>(
      ":scope > .cm-gutters",
    );
    if (gutter !== observedGutter) {
      resizeObserver?.disconnect();
      resizeObserver = null;
      observedGutter = gutter;
      if (gutter && typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(syncGutter);
        resizeObserver.observe(gutter);
      }
    }
    const width = gutter?.getBoundingClientRect().width ?? 0;
    scrollDOM.style.setProperty(GUTTER_WIDTH_PROP, `${width}px`);
    scrollDOM.classList.toggle(HAS_GUTTER_CLASS, width > 0);
  };
  // CM creates/destroys the gutter on every `setState`; watch the scroller so
  // the width variable follows the new gutter node.
  const mutationObserver =
    typeof MutationObserver !== "undefined"
      ? new MutationObserver(syncGutter)
      : null;
  mutationObserver?.observe(scrollDOM, { childList: true });
  syncGutter();

  return () => {
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    scrollDOM.style.removeProperty(GUTTER_WIDTH_PROP);
    scrollDOM.classList.remove(HAS_GUTTER_CLASS);
    if (slot.parentNode === sizer) slot.remove();

    const stillAttached = scrollDOM.querySelector(
      `[data-basalt-title-slot]`,
    );
    if (!stillAttached && sizer.parentNode === scrollDOM) {
      sizer.remove();
      if (!hadTitle) editorDom.removeAttribute("data-basalt-title");
    } else if (!stillAttached && !hadTitle) {
      editorDom.removeAttribute("data-basalt-title");
    }
  };
}
