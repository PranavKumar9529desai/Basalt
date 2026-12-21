import { createIconSvg } from "@workspace/ui/components/icons";
import { leafModeOrDefault } from "@workspace/utils";
import type { OpenLinkFn } from "./query-types";
import type { BlockUi } from "./registry";

/**
 * The code-toggle chip for block widgets. Same markup and classes as
 * `createCodeToggleButton`, but driven by the kernel's `reveal()` because a
 * mounted widget has no EditorView. (A `mousedown` reveals the raw markdown
 * without moving the caret into the block on a plain click.)
 */
export function revealButton(ui: BlockUi<unknown>): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = "cm-code-btn-toggle cm-widget-source";
  btn.type = "button";
  const title = "Edit as raw Markdown";
  btn.title = title;
  btn.setAttribute("aria-label", title);
  btn.replaceChildren(
    createIconSvg("code-2", { size: 14, stroke: 2 }) ?? document.createDocumentFragment(),
  );
  btn.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (ui.openEditSession) ui.openEditSession();
    else ui.reveal();
  });
  return btn;
}

/**
 * Delegated `a.internal-link` navigation for a widget's result HTML. Bound
 * once on the shell element, so innerHTML swaps keep working; returns the
 * disposer the caller passes to `ui.onDispose`.
 *
 * `data-name` is the note name query rows emit; `data-href` is the target a
 * diagram renderer reports on a classed `internal-link` label; the anchor text
 * is the last resort.
 */
export function bindLinkClicks(
  el: HTMLElement,
  openLink: OpenLinkFn | undefined,
): () => void {
  if (!openLink) return () => {};
  const onClick = (event: MouseEvent) => {
    const target = event.target;
    const anchor =
      target instanceof Element ? target.closest("a.internal-link") : null;
    if (!anchor) return;
    event.preventDefault();
    const name = (
      anchor.getAttribute("data-name") ??
      anchor.getAttribute("data-href") ??
      anchor.textContent ??
      ""
    ).trim();
    if (name) openLink(name, { mode: leafModeOrDefault(event) });
  };
  el.addEventListener("click", onClick);
  return () => el.removeEventListener("click", onClick);
}
