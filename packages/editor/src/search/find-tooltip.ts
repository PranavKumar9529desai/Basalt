/**
 * Token-themed hover label for find-panel icon buttons. The browser's native
 * `title` bubble ignores the app theme and duplicates the ARIA label, so the
 * panel renders its own fixed-position label instead.
 *
 * Styling is inline and the node lives on `document.body` on purpose:
 * `EditorView.baseTheme` scopes its selectors under the editor root, and the
 * panel's `overflow: hidden` would clip a child tooltip. Both constraints
 * disappear only by escaping the editor subtree.
 */
const TOOLTIP_GAP = 6;

export class FindTooltip {
  private readonly el = createElement();

  show(anchor: HTMLElement): void {
    const label = anchor.dataset.tooltip;
    if (!label) return;

    this.el.textContent = label;
    this.el.style.display = "block";
    this.el.style.visibility = "hidden";
    const anchorRect = anchor.getBoundingClientRect();
    const rect = this.el.getBoundingClientRect();

    let top = anchorRect.top - rect.height - TOOLTIP_GAP;
    if (top < 4) top = anchorRect.bottom + TOOLTIP_GAP;
    const left = Math.min(
      Math.max(4, anchorRect.left + anchorRect.width / 2 - rect.width / 2),
      window.innerWidth - rect.width - 4,
    );

    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
    this.el.style.visibility = "visible";
  }

  hide(): void {
    this.el.style.display = "none";
  }

  destroy(): void {
    this.el.remove();
  }
}

function createElement(): HTMLDivElement {
  const el = document.createElement("div");
  el.className = "basalt-find-tooltip";
  el.setAttribute("role", "tooltip");
  const style = el.style;
  style.position = "fixed";
  style.zIndex = "1000";
  style.pointerEvents = "none";
  style.display = "none";
  style.whiteSpace = "nowrap";
  style.padding = "3px 7px";
  style.borderRadius = "var(--sat-radius-sm, 4px)";
  style.border = "1px solid var(--sat-layout-border)";
  style.background = "var(--sat-surface-4)";
  style.color = "var(--sat-text-primary)";
  style.boxShadow = "var(--sat-shadow-md)";
  style.fontFamily = "var(--sat-font-sans)";
  style.fontSize = "var(--sat-type-label, 11px)";
  style.lineHeight = "1.4";
  document.body.append(el);
  return el;
}
