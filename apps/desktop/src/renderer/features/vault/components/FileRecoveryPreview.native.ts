import { formatAbsoluteTimestamp } from "@workspace/ui";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";

import type { RecoveryDiffState, RecoveryPreview } from "../types";

export interface FileRecoveryPreviewOptions {
  preview: RecoveryPreview;
  showDiff: boolean;
  diff: RecoveryDiffState;
  diffFrom: string | null;
  diffTo: string | null;
  onRetry: () => void;
}

export interface FileRecoveryPreviewHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<FileRecoveryPreviewOptions>): void;
  destroy(): void;
}

/**
 * Native reader for the selected recovery version (ADR-0151): content,
 * missing/error retry, and the diff view with truncation notice.
 */
export function mountFileRecoveryPreview(
  host: HTMLElement,
  initial: FileRecoveryPreviewOptions,
): FileRecoveryPreviewHandle {
  let current: FileRecoveryPreviewOptions = { ...initial };
  let destroyed = false;
  let retryControl: ReturnType<typeof mountVanillaButton> | null = null;

  const element = document.createElement("div");
  element.className = "flex min-h-0 flex-1 flex-col";
  host.appendChild(element);

  const destroyControls = (): void => {
    retryControl?.destroy();
    retryControl = null;
  };

  const render = (): void => {
    if (destroyed) return;
    destroyControls();
    element.replaceChildren();
    const { preview, showDiff, diff } = current;

    if (showDiff) {
      if (diff.status === "ready") {
        const lines = diff.diff.lines;
        if (diff.diff.truncated && lines.length === 0) {
          const center = document.createElement("div");
          center.className =
            "flex min-h-0 flex-1 items-center justify-center px-4 text-center";
          const notice = document.createElement("span");
          notice.setAttribute("data-recovery-preview-body", "");
          notice.className =
            "sat-type-compact text-[var(--sat-text-muted)]";
          notice.textContent =
            "Snapshot exceeds the 256 KB diff limit. Turn off Show changes to preview or restore.";
          center.appendChild(notice);
          element.appendChild(center);
          return;
        }
        if (!diff.diff.truncated && lines.every((line) => line.kind === "equal")) {
          return;
        }
        const wrap = document.createElement("div");
        wrap.className = "flex min-h-0 flex-1 flex-col";
        const fromLabel = current.diffFrom
          ? formatAbsoluteTimestamp(Number(current.diffFrom))
          : "";
        const toLabel = current.diffTo
          ? formatAbsoluteTimestamp(Number(current.diffTo))
          : "";
        const headerLabel =
          fromLabel && fromLabel !== toLabel
            ? `${fromLabel} → ${toLabel}`
            : toLabel;
        const header = document.createElement("div");
        header.className =
          "shrink-0 border-b border-[var(--sat-layout-border)] px-3 py-1.5 sat-type-compact text-[var(--sat-text-muted)]";
        header.textContent = headerLabel;
        const scroll = document.createElement("div");
        scroll.className = "min-h-0 flex-1 overflow-y-auto";
        const body = document.createElement("div");
        body.setAttribute("data-recovery-preview-body", "");
        body.className = "py-2 select-text";
        lines.forEach((line, index) => {
          const row = document.createElement("div");
          row.className =
            line.kind === "insert"
              ? "flex gap-2 bg-[var(--sat-diff-insert-bg)] px-3 py-px font-mono sat-type-compact leading-relaxed"
              : line.kind === "delete"
                ? "flex gap-2 bg-[var(--sat-diff-delete-bg)] px-3 py-px font-mono sat-type-compact leading-relaxed"
                : "flex gap-2 px-3 py-px font-mono sat-type-compact leading-relaxed";
          const prefix = document.createElement("span");
          prefix.setAttribute("aria-hidden", "true");
          prefix.className =
            "w-3 shrink-0 select-none text-[var(--sat-text-faint)]";
          prefix.textContent =
            line.kind === "insert" ? "+" : line.kind === "delete" ? "-" : " ";
          const textEl = document.createElement("span");
          textEl.className =
            "whitespace-pre-wrap break-words text-[var(--sat-text-primary)]";
          if (line.segments) {
            line.segments.forEach((segment) => {
              const seg = document.createElement("span");
              if (segment.kind === "insert") {
                seg.className = "bg-[var(--sat-diff-insert-token)]";
              } else if (segment.kind === "delete") {
                seg.className = "bg-[var(--sat-diff-delete-token)]";
              }
              seg.textContent = segment.text;
              textEl.appendChild(seg);
            });
          } else {
            textEl.textContent = line.text || "\u00a0";
          }
          row.append(prefix, textEl);
          row.dataset.lineIndex = String(index);
          body.appendChild(row);
        });
        if (diff.diff.truncated) {
          const footer = document.createElement("div");
          footer.className =
            "px-3 pt-2 sat-type-micro text-[var(--sat-text-muted)]";
          footer.textContent = "Diff truncated at 4,000 lines.";
          body.appendChild(footer);
        }
        scroll.appendChild(body);
        wrap.append(header, scroll);
        element.appendChild(wrap);
        return;
      }
      if (diff.status === "error") {
        const center = document.createElement("div");
        center.className =
          "flex min-h-0 flex-1 items-center justify-center gap-2";
        const message = document.createElement("span");
        message.className = "sat-type-compact text-[var(--sat-state-danger)]";
        message.textContent = diff.message;
        center.appendChild(message);
        element.appendChild(center);
      }
      return;
    }

    if (preview.status === "ready") {
      const scroll = document.createElement("div");
      scroll.className = "min-h-0 flex-1 overflow-y-auto";
      const pre = document.createElement("pre");
      pre.setAttribute("data-recovery-preview-body", "");
      pre.className =
        "whitespace-pre-wrap break-words p-4 font-mono sat-type-compact leading-relaxed text-[var(--sat-text-primary)] select-text";
      pre.textContent = preview.content;
      scroll.appendChild(pre);
      element.appendChild(scroll);
      return;
    }

    if (preview.status === "missing" || preview.status === "error") {
      const center = document.createElement("div");
      center.className =
        "flex min-h-0 flex-1 items-center justify-center gap-2";
      const message = document.createElement("span");
      message.className = "sat-type-compact text-[var(--sat-state-danger)]";
      message.textContent =
        preview.status === "error" ? preview.message : "Version unavailable";
      center.appendChild(message);
      const retry = mountVanillaButton({
        type: "button",
        className:
          "inline-flex h-7 cursor-pointer items-center justify-center rounded-[6px] border border-[var(--sat-layout-border)] bg-transparent px-2.5 sat-type-body text-[var(--sat-text-primary)] hover:bg-[var(--sat-wash-hover)]",
        onClick: () => current.onRetry(),
      });
      retry.element.textContent = "Retry";
      retryControl = retry;
      center.appendChild(retry.element);
      element.appendChild(center);
    }
  };

  render();

  return {
    element,
    update(next) {
      if (destroyed) return;
      current = { ...current, ...next };
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      destroyControls();
      element.replaceChildren();
      element.remove();
    },
  };
}
