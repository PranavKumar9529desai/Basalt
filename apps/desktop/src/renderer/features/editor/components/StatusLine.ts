export interface StatusLineHandle {
  readonly element: HTMLDivElement;
  setStatus(status: string | null): void;
  destroy(): void;
}

/**
 * Ephemeral status line under the editor (save errors, open errors,
 * external-change notices). Controlled imperatively without React.
 */
export function mountStatusLine(initialStatus: string | null = null): StatusLineHandle {
  const el = document.createElement("div");
  el.setAttribute("data-basalt-editor-status-line", "true");
  el.className = "px-3 py-1 sat-type-compact text-[var(--sat-text-muted)] shrink-0";

  const setStatus = (status: string | null): void => {
    if (status) {
      el.textContent = status;
      el.hidden = false;
    } else {
      el.textContent = "";
      el.hidden = true;
    }
  };

  setStatus(initialStatus);

  return {
    element: el,
    setStatus,
    destroy(): void {
      el.remove();
    },
  };
}
