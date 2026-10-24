import type { EditorView } from "@codemirror/view";

/**
 * Scroller-injected inline title, structured like Obsidian's `.cm-sizer`.
 *
 * CM's scroller is a row of [gutters, content]. Putting the title above the
 * content by switching the scroller to a column turns the gutter into a
 * full-height block between them. Instead, mirror Obsidian: move the gutter
 * and content into `.basalt-cm-content-container`, put that inside a centered
 * `.basalt-cm-sizer`, and place the title as a sibling above the container.
 * Title, properties block, and gutter then share the sizer's left edge while
 * body lines begin after the gutter.
 *
 * The caller mounts its own React root into `slot` and owns its lifecycle;
 * this helper owns only the DOM restructure and the layout flag.
 */
const SIZER_CLASS = "basalt-cm-sizer";
const CONTAINER_CLASS = "basalt-cm-content-container";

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
    const container = document.createElement("div");
    container.className = CONTAINER_CLASS;

    const gutters = scrollDOM.querySelector<HTMLElement>(":scope > .cm-gutters");
    // Real views expose `contentDOM`; the test double only has the scroller.
    const contentDOM =
      view.contentDOM ?? scrollDOM.querySelector<HTMLElement>(".cm-content");
    if (gutters) container.appendChild(gutters);
    if (contentDOM) container.appendChild(contentDOM);
    sizer.appendChild(container);
    scrollDOM.prepend(sizer);
  }

  const container = sizer.querySelector<HTMLElement>(`.${CONTAINER_CLASS}`);
  if (container) sizer.insertBefore(slot, container);

  /** Publish the live gutter width so the properties block can break out of
   *  the content column to the sizer's left edge (Obsidian aligns metadata
   *  with the title, not with indented body lines). */
  let resizeObserver: ResizeObserver | null = null;
  let observedGutter: Element | null = null;
  const syncGutter = () => {
    if (!container) return;
    const gutter = container.querySelector<HTMLElement>(":scope > .cm-gutters");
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
    sizer.style.setProperty("--sat-gutter-width", `${width}px`);
    sizer.classList.toggle("basalt-has-gutter", width > 0);
  };
  const mutationObserver =
    typeof MutationObserver !== "undefined" && container
      ? new MutationObserver(syncGutter)
      : null;
  if (container) mutationObserver?.observe(container, { childList: true });
  syncGutter();

  return () => {
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    sizer.style.removeProperty("--sat-gutter-width");
    sizer.classList.remove("basalt-has-gutter");
    if (slot.parentNode === sizer) slot.remove();

    const stillAttached = scrollDOM.querySelector(
      `[data-basalt-title-slot]`,
    );
    if (!stillAttached && sizer.parentNode === scrollDOM) {
      // Restore CM's expected direct children: gutters then content.
      const gutters = container?.querySelector<HTMLElement>(
        ":scope > .cm-gutters",
      );
      const contentDOM = container?.querySelector<HTMLElement>(".cm-content");
      if (gutters) scrollDOM.appendChild(gutters);
      if (contentDOM) scrollDOM.appendChild(contentDOM);
      sizer.remove();
      if (!hadTitle) editorDom.removeAttribute("data-basalt-title");
    } else if (!stillAttached && !hadTitle) {
      editorDom.removeAttribute("data-basalt-title");
    }
  };
}
