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
  btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>`;
  btn.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    ui.reveal();
  });
  return btn;
}

/**
 * Delegated `a.internal-link` navigation for a widget's result HTML. Bound
 * once on the shell element, so innerHTML swaps keep working; returns the
 * disposer the caller passes to `ui.onDispose`.
 */
export function bindLinkClicks(
  el: HTMLElement,
  openLink: OpenLinkFn | undefined,
): () => void {
  if (!openLink) return () => {};
  const onClick = (event: MouseEvent) => {
    const anchor = (event.target as HTMLElement | null)?.closest?.(
      "a.internal-link",
    );
    if (!anchor) return;
    event.preventDefault();
    const name = anchor.getAttribute("data-name") ?? anchor.textContent ?? "";
    if (name) openLink(name.trim());
  };
  el.addEventListener("click", onClick);
  return () => el.removeEventListener("click", onClick);
}
