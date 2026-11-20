/** Per-document Properties block collapse state and its live DOM update. */
export class PropertiesCollapseState {
  private readonly perDocument = new Map<string, boolean>();

  isCollapsed(path: string | null | undefined): boolean {
    return path ? (this.perDocument.get(path) ?? false) : false;
  }

  /** A live value for this document outranks a stale per-tab memento. */
  has(path: string): boolean {
    return this.perDocument.has(path);
  }

  set(path: string, collapsed: boolean): void {
    this.perDocument.set(path, collapsed);
  }

  rename(from: string, to: string): void {
    const collapsed = this.perDocument.get(from);
    if (collapsed === undefined) return;
    this.perDocument.delete(from);
    this.perDocument.set(to, collapsed);
  }

  /** The block widget does not remount on collapse, so update its live DOM. */
  applyDom(container: HTMLElement | null, collapsed: boolean): void {
    const root = container?.querySelector<HTMLElement>(
      ".cm-frontmatter-properties",
    );
    if (!root) return;
    root.classList.toggle("is-collapsed", collapsed);
    root
      .querySelector<HTMLElement>(".cm-frontmatter-properties-header")
      ?.setAttribute("aria-expanded", String(!collapsed));
  }
}
