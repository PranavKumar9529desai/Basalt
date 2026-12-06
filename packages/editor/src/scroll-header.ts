import type { EditorView } from "@codemirror/view";

/**
 * Scroller-injected inline title, structured like Obsidian's `.cm-sizer`.
 *
 * Obsidian moves CM's gutter and content into
 * `.cm-sizer > .cm-contentContainer`, then puts the inline title (and, in
 * their editor, the properties panel) in the sizer above that row. Title,
 * gutter, and body then share one centered readable column with no
 * grid tracks or measured offsets.
 *
 * That tree needs a CodeMirror patch: upstream's gutter view attaches itself
 * with `scrollDOM.insertBefore(gutters, contentDOM)`, which throws once
 * content lives in a wrapper. Basalt patches `@codemirror/view` (see
 * `patches/@codemirror%2Fview@6.39.15.patch`) to insert relative to
 * `contentDOM.parentNode` instead. Keep that patch whenever this helper
 * reparents, and keep the `gutter-reparent` integration test green.
 *
 * The caller mounts its own React root into `slot` and owns its lifecycle;
 * this helper owns only the DOM restructure and the layout flag.
 */
const SIZER_CLASS = "cm-sizer";
const CONTAINER_CLASS = "cm-contentContainer";
const GUTTER_WIDTH_PROP = "--sat-gutter-width";
const HAS_GUTTER_CLASS = "basalt-has-gutter";

export function attachScrollHeader(
  view: EditorView,
  slot: HTMLElement,
): () => void {
  const scrollDOM = view.scrollDOM;
  slot.classList.add("cm-scroller-title", "inline-title");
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
    sizer.className = `${SIZER_CLASS} basalt-cm-sizer`;

    const container = document.createElement("div");
    container.className = CONTAINER_CLASS;

    const gutters = scrollDOM.querySelector<HTMLElement>(":scope > .cm-gutters");
    const contentDOM =
      view.contentDOM ?? scrollDOM.querySelector<HTMLElement>(".cm-content");
    if (gutters) container.appendChild(gutters);
    if (contentDOM) container.appendChild(contentDOM);
    sizer.appendChild(container);
    scrollDOM.prepend(sizer);
  }

  const container = sizer.querySelector<HTMLElement>(
    `:scope > .${CONTAINER_CLASS}`,
  );
  sizer.insertBefore(slot, container);

  // Publish the live gutter width so the properties block can break out of
  // the content column to the sizer's left edge (Obsidian aligns metadata
  // with the title, not with indented body lines).
  let resizeObserver: ResizeObserver | null = null;
  let observedGutter: Element | null = null;
  let lastWidth = -1;
  const applyGutterWidth = (width: number) => {
    if (width === lastWidth) return;
    lastWidth = width;
    sizer!.style.setProperty(GUTTER_WIDTH_PROP, `${width}px`);
    sizer!.classList.toggle(HAS_GUTTER_CLASS, width > 0);
  };
  const syncGutter = () => {
    if (!container) return;
    const gutter = container.querySelector<HTMLElement>(
      ":scope > .cm-gutters",
    );
    if (gutter === observedGutter) return;
    resizeObserver?.disconnect();
    resizeObserver = null;
    observedGutter = gutter;
    if (!gutter) {
      applyGutterWidth(0);
      return;
    }
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        const width =
          entry?.borderBoxSize?.[0]?.inlineSize ??
          entry?.contentRect?.width ??
          gutter.getBoundingClientRect().width;
        applyGutterWidth(width);
      });
      resizeObserver.observe(gutter);
    } else {
      applyGutterWidth(gutter.getBoundingClientRect().width);
    }
  };
  // CM replaces its gutter node on every `setState`; watch the container so
  // the width variable follows the new gutter.
  const mutationObserver =
    typeof MutationObserver !== "undefined" && container
      ? new MutationObserver(syncGutter)
      : null;
  if (container) mutationObserver?.observe(container, { childList: true });
  syncGutter();

  return () => {
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    sizer!.style.removeProperty(GUTTER_WIDTH_PROP);
    sizer!.classList.remove(HAS_GUTTER_CLASS);
    if (slot.parentNode === sizer) slot.remove();

    const stillAttached = scrollDOM.querySelector(
      `[data-basalt-title-slot]`,
    );
    if (!stillAttached && sizer!.parentNode === scrollDOM) {
      // Restore CM's expected direct children: gutter then content.
      const gutters = container?.querySelector(":scope > .cm-gutters");
      const contentDOM = container?.querySelector(":scope > .cm-content");
      if (gutters) scrollDOM.appendChild(gutters);
      if (contentDOM) scrollDOM.appendChild(contentDOM);
      sizer!.remove();
      if (!hadTitle) editorDom.removeAttribute("data-basalt-title");
    } else if (!stillAttached && !hadTitle) {
      editorDom.removeAttribute("data-basalt-title");
    }
  };
}
