import { createIconSvg } from "@workspace/icons";
import { formatAbsoluteTimestamp, formatSize, label } from "@workspace/ui";
import {
  mountVanillaButton,
  mountVanillaInput,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";

import { recoveryFileBadge } from "../lib/recovery";
import type { RecoveryListStatus, RecoveryVersion } from "../types";

export interface FileRecoveryColumnOptions {
  files: string[];
  filesStatus: RecoveryListStatus;
  filesError: string | null;
  query: string;
  onQueryChange: (value: string) => void;
  selectedPath: string;
  onSelectPath: (path: string) => void;
  versions: RecoveryVersion[];
  versionsStatus: RecoveryListStatus;
  selectedTimestamp: string | null;
  onSelectVersion: (timestamp: string) => void;
  onRetryFiles: () => void;
}

export interface FileRecoveryColumnHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<FileRecoveryColumnOptions>): void;
  destroy(): void;
}

/**
 * Native file-recovery left column (ADR-0151): vault file search that swaps
 * to the selected file's version timeline and returns to search on typing.
 */
export function mountFileRecoveryColumn(
  host: HTMLElement,
  initial: FileRecoveryColumnOptions,
): FileRecoveryColumnHandle {
  let current: FileRecoveryColumnOptions = {
    ...initial,
    files: [...initial.files],
    versions: [...initial.versions],
  };
  let destroyed = false;
  let cursor = 0;
  let lastInputValue = "";
  let rowControls: Array<VanillaControl<VanillaButtonOptions>> = [];

  const element = document.createElement("div");
  element.className =
    "flex min-w-0 flex-col border-r border-[var(--sat-layout-border)]";
  host.appendChild(element);

  const searchWrap = document.createElement("div");
  searchWrap.className = "shrink-0 p-2";
  const relative = document.createElement("div");
  relative.className = "relative";
  const icon = createIconSvg("search", {
    size: 14,
    className:
      "pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--sat-text-muted)]",
  });
  if (icon) {
    icon.setAttribute("aria-hidden", "true");
    relative.appendChild(icon);
  }

  const input = mountVanillaInput({
    ariaLabel: "File",
    className:
      "h-8 w-full rounded-[6px] border border-[var(--sat-layout-border)] bg-transparent pr-8 pl-8 sat-type-body text-[var(--sat-text-primary)] outline-hidden placeholder:text-[var(--sat-text-muted)]",
    value: "",
    attributes: { placeholder: "Choose a file…" },
    onValueChange: (value) => {
      current.onQueryChange(value);
      input.update({ value });
    },
  });
  const inputEl = input.element as HTMLInputElement;
  const onInputChange = (): void => {
    const value = inputEl.value;
    current.onQueryChange(value);
    input.update({ value });
  };
  inputEl.addEventListener("change", onInputChange);
  relative.appendChild(inputEl);

  const clearButton = mountVanillaButton({
    type: "button",
    ariaLabel: "Clear",
    className:
      "absolute top-1/2 right-1 inline-flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent p-0 text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      current.onQueryChange("");
      input.update({ value: "" });
      inputEl.focus();
    },
  });
  const clearIcon = createIconSvg("x", { size: 12 });
  if (clearIcon) clearButton.element.appendChild(clearIcon);
  relative.appendChild(clearButton.element);
  searchWrap.appendChild(relative);
  element.appendChild(searchWrap);

  const listEl = document.createElement("div");
  listEl.className =
    "min-h-0 flex-1 overflow-y-auto basalt-slim-scroll";
  element.appendChild(listEl);

  const destroyRows = (): void => {
    for (const control of rowControls) control.destroy();
    rowControls = [];
  };

  const inHistory = (): boolean => current.selectedPath !== "";
  const activeIndex = (): number => {
    if (!inHistory() || !current.selectedTimestamp) return cursor;
    const index = current.versions.findIndex(
      (version) => version.timestamp === current.selectedTimestamp,
    );
    return index >= 0 ? index : cursor;
  };

  const addRowButton = (
    className: string,
    onClick: () => void,
    children: HTMLElement[],
  ): void => {
    const button = mountVanillaButton({
      type: "button",
      className,
      onClick,
    });
    button.element.append(...children);
    rowControls.push(button);
    listEl.appendChild(button.element);
  };

  const renderRows = (): void => {
    destroyRows();
    listEl.replaceChildren();
    const history = inHistory();
    const versions = current.versions;
    const files = current.files;
    const count = history ? versions.length : files.length;
    const status = history ? current.versionsStatus : current.filesStatus;
    const loading = status === "loading" && count === 0;

    if (current.filesError && !history) {
      const row = document.createElement("div");
      row.className = "flex items-center justify-between gap-2 px-3 py-2";
      const message = document.createElement("span");
      message.className =
        "min-w-0 truncate sat-type-compact text-[var(--sat-state-danger)]";
      message.textContent = current.filesError;
      const retry = mountVanillaButton({
        type: "button",
        className:
          "inline-flex h-7 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--sat-layout-border)] bg-transparent px-2.5 sat-type-body text-[var(--sat-text-primary)]",
        onClick: () => current.onRetryFiles(),
      });
      retry.element.textContent = "Retry";
      rowControls.push(retry);
      row.append(message, retry.element);
      listEl.appendChild(row);
      return;
    }
    if (loading) return;
    if (count === 0) {
      const empty = document.createElement("p");
      empty.className = "px-3 py-2 sat-type-compact text-[var(--sat-text-muted)]";
      empty.textContent = history
        ? "No versions"
        : current.query
          ? "No files found"
          : "";
      listEl.appendChild(empty);
      return;
    }

    const active = activeIndex();
    if (history) {
      versions.forEach((version) => {
        const selected = version.timestamp === current.selectedTimestamp;
        const className = `flex h-12 w-full cursor-pointer flex-col items-start justify-center rounded-[6px] border-0 px-2 text-left sat-type-compact ${
          selected
            ? "bg-[var(--sat-accent-fill)] text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-fill)]"
            : "bg-transparent text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
        }`;
        const timestamp = document.createElement("span");
        timestamp.className = "truncate sat-type-compact";
        timestamp.textContent = formatAbsoluteTimestamp(
          Number(version.timestamp),
        );
        const size = document.createElement("span");
        size.className = selected
          ? "sat-type-micro opacity-80"
          : "sat-type-micro text-[var(--sat-text-muted)]";
        size.textContent = formatSize(version.size_bytes);
        addRowButton(
          className,
          () => current.onSelectVersion(version.timestamp),
          [timestamp, size],
        );
      });
    } else {
      files.forEach((path, index) => {
        const selected = index === active;
        const className = `flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] border-0 px-2 text-left sat-type-body text-[var(--sat-text-primary)] ${
          selected
            ? "bg-[var(--sat-surface-3)]"
            : "bg-transparent hover:bg-[var(--sat-surface-2)]"
        }`;
        const name = document.createElement("span");
        name.className = "min-w-0 truncate";
        name.textContent = label(path);
        const children: HTMLElement[] = [name];
        const badge = recoveryFileBadge(path);
        if (badge) {
          const badgeEl = document.createElement("span");
          badgeEl.className =
            "shrink-0 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro text-[var(--sat-text-muted)]";
          badgeEl.textContent = badge;
          children.push(badgeEl);
        }
        addRowButton(className, () => current.onSelectPath(path), children);
      });
    }
  };

  const handleKeyDown = (event: KeyboardEvent): void => {
    const history = inHistory();
    const count = history ? current.versions.length : current.files.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (count === 0) return;
      const active = activeIndex();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = Math.max(0, Math.min(active + delta, count - 1));
      cursor = next;
      if (history) {
        const version = current.versions[next];
        if (version) current.onSelectVersion(version.timestamp);
      }
      renderRows();
      return;
    }
    if (event.key === "Enter" && !history) {
      const path = current.files[activeIndex()];
      if (path) {
        event.preventDefault();
        current.onSelectPath(path);
      }
    }
  };
  inputEl.addEventListener("keydown", handleKeyDown);

  const render = (): void => {
    if (destroyed) return;
    const history = inHistory();
    const displayValue = history ? label(current.selectedPath) : current.query;
    if (displayValue !== lastInputValue) {
      lastInputValue = displayValue;
      input.update({ value: displayValue });
    }
    clearButton.element.hidden = !(history || current.query !== "");
    renderRows();
  };

  render();
  inputEl.focus();

  return {
    element,
    update(next) {
      if (destroyed) return;
      const historyChanged =
        next.selectedPath !== undefined &&
        (next.selectedPath !== "") !== inHistory();
      current = {
        ...current,
        ...next,
        files: next.files ? [...next.files] : current.files,
        versions: next.versions ? [...next.versions] : current.versions,
      };
      if (historyChanged) cursor = 0;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      inputEl.removeEventListener("change", onInputChange);
      inputEl.removeEventListener("keydown", handleKeyDown);
      destroyRows();
      input.destroy();
      clearButton.destroy();
      element.remove();
    },
  };
}
