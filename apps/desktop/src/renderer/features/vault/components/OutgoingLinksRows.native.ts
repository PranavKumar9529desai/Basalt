/**
 * Native row builders for the Outgoing Links dock view (ADR-0151).
 * Rebuilds owned primitive controls inside one stable row element per update.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type {
  OutgoingLinkRow,
  OutgoingMatchRow,
  OutgoingSectionRow,
} from "../lib/outgoingRows";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";
import { highlightSegments } from "../lib/highlight";

export interface OutgoingRowCallbacks {
  readonly onToggleSection: (sectionId: string) => void;
  readonly onOpenLink: (entry: OutgoingLinkEntry) => void;
  readonly onOpenMatch: (match: OutgoingUnlinkedMatch) => void;
  readonly onLinkMatch: (match: OutgoingUnlinkedMatch, file: string) => void;
}

export interface OutgoingRowViewState {
  readonly linkingKeys: ReadonlySet<string>;
}

export interface OutgoingRowHandle {
  readonly element: HTMLElement;
  update(
    row:
      | OutgoingSectionRow
      | OutgoingLinkRow
      | OutgoingMatchRow
      | { kind: "empty"; id: "links" | "unlinked"; message: string },
    view: OutgoingRowViewState,
  ): void;
  destroy(): void;
}

const ICON_CLASS = "shrink-0 text-[var(--sat-text-muted)]";
const BUTTON_BASE =
  "inline-flex cursor-pointer items-center justify-center outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]";

function appendIcon(
  target: HTMLElement,
  name: string,
  size: number,
  className = ICON_CLASS,
): void {
  const icon = createIconSvg(name, { size, className });
  if (icon) target.appendChild(icon);
}

function spinnerElement(): HTMLSpanElement {
  const spinner = document.createElement("span");
  spinner.setAttribute("aria-hidden", "true");
  spinner.className =
    "inline-block size-3 shrink-0 animate-spin rounded-full border-2 border-[var(--sat-text-muted)] border-t-[var(--sat-accent-primary)]";
  return spinner;
}

function mountTooltip(
  store: DisposableStore,
  triggerEl: HTMLElement,
  text: string,
): void {
  const tip = mountVanillaTooltip({
    triggerEl,
    text,
    side: "bottom",
    sideOffset: 4,
  });
  store.add(() => tip.destroy());
}

function mountButton(
  store: DisposableStore,
  options: Parameters<typeof mountVanillaButton>[0],
): HTMLElement {
  const control = mountVanillaButton(options);
  store.add(() => control.destroy());
  return control.element;
}

function appendHighlighted(target: HTMLElement, match: OutgoingUnlinkedMatch): void {
  for (const segment of highlightSegments(match.excerpt, match.matchText)) {
    const span = document.createElement("span");
    if (segment.match) {
      span.className = "text-[var(--sat-accent-primary)]";
    }
    span.textContent = segment.text;
    target.appendChild(span);
  }
}

function renderSection(
  root: HTMLElement,
  store: DisposableStore,
  row: OutgoingSectionRow,
  callbacks: OutgoingRowCallbacks,
): void {
  const button = mountButton(store, {
    type: "button",
    ariaLabel: `${row.collapsed ? "Expand" : "Collapse"} ${row.label.toLowerCase()}`,
    attributes: { "aria-expanded": String(!row.collapsed) },
    className: `${BUTTON_BASE} h-6 w-full justify-start gap-1 rounded-[var(--sat-radius-sm)] px-1.5 sat-type-label font-medium text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]`,
    onClick: () => callbacks.onToggleSection(row.id),
  });
  const chevron = document.createElement("span");
  chevron.className = `flex shrink-0 items-center transition-transform duration-100${
    row.collapsed ? "" : " rotate-90"
  }`;
  appendIcon(chevron, "chevron-right", 12);
  const label = document.createElement("span");
  label.textContent = row.label;
  button.append(chevron, label);
  if (row.count !== null) {
    const count = document.createElement("span");
    count.className =
      "ml-auto shrink-0 rounded-full bg-[var(--sat-surface-3)] px-1.5 sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
    count.textContent = String(row.count);
    button.append(count);
  }
  root.appendChild(button);
}

function glyphName(entry: OutgoingLinkEntry): string {
  if (entry.resolvedPath === null) return "file-plus";
  switch (entry.subpathKind) {
    case "heading":
      return "heading";
    case "block":
      return "layout-list";
    case "missing":
      return "file-unknown";
    default:
      return "link";
  }
}

function linkAccessibleName(row: OutgoingLinkRow): string {
  const entry = row.entry;
  return [
    entry.display,
    row.kindLabel,
    row.folderSubtext,
    row.missingAnchor ? "heading not found" : null,
    row.unresolved ? "(not created yet)" : null,
  ]
    .filter(Boolean)
    .join(", ");
}

function renderLink(
  root: HTMLElement,
  store: DisposableStore,
  row: OutgoingLinkRow,
  callbacks: OutgoingRowCallbacks,
): void {
  const entry = row.entry;
  const button = mountButton(store, {
    type: "button",
    ariaLabel: linkAccessibleName(row),
    className: `${BUTTON_BASE} h-full w-full justify-start gap-2 rounded-[var(--sat-radius-md)] px-1.5 font-normal hover:bg-[var(--sat-surface-3)]`,
    onClick: () => callbacks.onOpenLink(entry),
  });
  const glyph = document.createElement("span");
  glyph.className = "flex shrink-0 items-center";
  appendIcon(glyph, glyphName(entry), 14);
  const display = document.createElement("span");
  display.className =
    "min-w-0 flex-1 truncate text-left sat-type-body text-[var(--sat-text-primary)]";
  display.textContent = entry.display;
  button.append(glyph, display);
  if (row.kindLabel) {
    const kind = document.createElement("span");
    kind.className =
      "shrink-0 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1 sat-type-micro text-[var(--sat-text-muted)]";
    kind.textContent = row.kindLabel;
    button.append(kind);
  }
  if (row.folderSubtext) {
    const folder = document.createElement("span");
    folder.className =
      "min-w-0 truncate sat-type-micro text-[var(--sat-text-faint)]";
    folder.textContent = row.folderSubtext;
    button.append(folder);
  }
  if (row.missingAnchor) {
    const missing = document.createElement("span");
    missing.className =
      "shrink-0 sat-type-micro text-[var(--sat-text-muted)]";
    missing.textContent = "Heading not found";
    button.append(missing);
  }
  if (row.unresolved) {
    const unresolved = document.createElement("span");
    unresolved.className =
      "shrink-0 sat-type-micro text-[var(--sat-text-muted)]";
    unresolved.textContent = "Not created yet";
    button.append(unresolved);
  }
  if (!row.unresolved) {
    mountTooltip(store, button, entry.resolvedPath ?? entry.display);
  }
  root.appendChild(button);
}

function renderMatch(
  root: HTMLElement,
  store: DisposableStore,
  row: OutgoingMatchRow,
  callbacks: OutgoingRowCallbacks,
  view: OutgoingRowViewState,
): void {
  const { match } = row;
  const wrap = document.createElement("div");
  wrap.className =
    "flex h-full flex-col justify-center gap-0.5 pl-3 pr-1";
  const top = document.createElement("div");
  top.className =
    "flex min-w-0 items-center border-l border-[var(--sat-layout-border)] pl-2";
  const open = mountButton(store, {
    type: "button",
    ariaLabel: `${match.excerpt} · line ${match.line}`,
    className: `${BUTTON_BASE} h-5 min-w-0 flex-1 justify-start gap-2 rounded-[var(--sat-radius-sm)] px-1 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]`,
    onClick: () => callbacks.onOpenMatch(match),
  });
  const excerpt = document.createElement("span");
  excerpt.className = "min-w-0 flex-1 truncate text-left";
  appendHighlighted(excerpt, match);
  const line = document.createElement("span");
  line.className =
    "shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-faint)]";
  line.textContent = `L${match.line}`;
  open.append(excerpt, line);
  top.appendChild(open);

  const chips = document.createElement("div");
  chips.className =
    "flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden pl-9";
  chips.setAttribute("data-testid", "outgoing-match-chips");
  for (const file of match.files) {
    const busy = view.linkingKeys.has(
      `${file}:${match.line}:${match.startColumn}`,
    );
    const chip = mountButton(store, {
      type: "button",
      ariaLabel: `Create link to ${file}`,
      disabled: busy,
      className: `${BUTTON_BASE} h-5 min-w-0 max-w-full gap-1 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1.5 sat-type-micro font-normal text-[var(--sat-text-muted)] hover:text-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-60`,
      onClick: () => callbacks.onLinkMatch(match, file),
    });
    if (busy) {
      chip.appendChild(spinnerElement());
    } else {
      appendIcon(chip, "link-plus", 11, "shrink-0");
    }
    const label = document.createElement("span");
    label.className = "min-w-0 truncate";
    label.textContent = file;
    label.setAttribute("title", file);
    chip.appendChild(label);
    chips.appendChild(chip);
  }
  wrap.append(top, chips);
  root.appendChild(wrap);
}

function renderEmpty(root: HTMLElement, message: string): void {
  const p = document.createElement("p");
  p.className =
    "flex h-full items-center pl-5 sat-type-label text-[var(--sat-text-muted)]";
  p.textContent = message;
  root.appendChild(p);
}

export function createOutgoingRowElement(
  callbacks: OutgoingRowCallbacks,
): OutgoingRowHandle {
  const element = document.createElement("div");
  element.className = "h-full w-full";
  let store = new DisposableStore();
  let disposed = false;

  return {
    element,
    update(row, view) {
      if (disposed) return;
      store.dispose();
      store = new DisposableStore();
      element.replaceChildren();
      switch (row.kind) {
        case "section":
          renderSection(element, store, row, callbacks);
          break;
        case "link":
          renderLink(element, store, row, callbacks);
          break;
        case "match":
          renderMatch(element, store, row, callbacks, view);
          break;
        case "empty":
          renderEmpty(element, row.message);
          break;
      }
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      store.dispose();
      element.remove();
    },
  };
}
