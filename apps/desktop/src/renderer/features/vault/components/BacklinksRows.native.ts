/**
 * Native row builders for the Backlinks dock view (ADR-0151). Each mounted
 * virtual row rebuilds its primitive controls inside one stable element so
 * the virtualizer can reuse/position DOM nodes across row updates.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { stemOf } from "@workspace/utils/pure";
import { DisposableStore } from "@workspace/utils/pure";
import type { BacklinksRow } from "../lib/backlinkRows";
import type { BacklinkEntry, BacklinkMention } from "../types";
import { highlightSegments } from "../lib/highlight";

export interface BacklinkRowCallbacks {
  readonly onOpenNote: (path: string, line?: number) => void;
  readonly onToggleSection: (sectionId: string) => void;
  readonly onToggleFolder: (folder: string) => void;
  readonly onToggleNote: (path: string) => void;
  readonly onShowAllMentions: (path: string) => void;
  readonly onLinkMention: (entry: BacklinkEntry, mention: BacklinkMention) => void;
}

export interface BacklinkRowViewState {
  readonly linkingKeys: ReadonlySet<string>;
}

export interface BacklinkRowHandle {
  readonly element: HTMLElement;
  update(row: BacklinksRow, view: BacklinkRowViewState): void;
  destroy(): void;
}

const ICON_CLASS = "shrink-0 text-[var(--sat-text-muted)]";

function appendHighlighted(
  target: HTMLElement,
  excerpt: string,
  matchText?: string | null,
): void {
  for (const segment of highlightSegments(excerpt, matchText)) {
    if (segment.match) {
      const mark = document.createElement("mark");
      mark.className =
        "rounded-[2px] bg-[var(--sat-accent-primary)]/15 text-[var(--sat-accent-primary)]";
      mark.textContent = segment.text;
      target.appendChild(mark);
    } else {
      const span = document.createElement("span");
      span.textContent = segment.text;
      target.appendChild(span);
    }
  }
}

function spinnerElement(): HTMLSpanElement {
  const spinner = document.createElement("span");
  spinner.setAttribute("aria-hidden", "true");
  spinner.className =
    "inline-block size-3 shrink-0 animate-spin rounded-full border-2 border-[var(--sat-text-muted)] border-t-[var(--sat-accent-primary)]";
  return spinner;
}

function appendIcon(
  target: HTMLElement,
  name: string,
  size: number,
  className = ICON_CLASS,
  stroke = 1.5,
): void {
  const icon = createIconSvg(name, { size, stroke, className });
  if (icon) target.appendChild(icon);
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

function renderSection(
  root: HTMLElement,
  store: DisposableStore,
  row: Extract<BacklinksRow, { kind: "section" }>,
  callbacks: BacklinkRowCallbacks,
): void {
  const button = mountButton(store, {
    type: "button",
    ariaLabel: `${row.collapsed ? "Expand" : "Collapse"} ${row.label.toLowerCase()}`,
    attributes: { "aria-expanded": String(!row.collapsed) },
    className:
      "inline-flex h-6 w-full cursor-pointer items-center justify-start gap-1 rounded-[var(--sat-radius-sm)] px-1.5 sat-type-label font-medium text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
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

function renderFolder(
  root: HTMLElement,
  store: DisposableStore,
  row: Extract<BacklinksRow, { kind: "folder" }>,
  callbacks: BacklinkRowCallbacks,
): void {
  const button = mountButton(store, {
    type: "button",
    ariaLabel: `${row.collapsed ? "Expand" : "Collapse"} folder ${row.label}`,
    attributes: { "aria-expanded": String(!row.collapsed) },
    className:
      "inline-flex h-6 w-full cursor-pointer items-center justify-start gap-1 rounded-[var(--sat-radius-sm)] px-1.5 sat-type-label font-medium text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
    onClick: () => callbacks.onToggleFolder(row.folder),
  });
  const chevron = document.createElement("span");
  chevron.className = `flex shrink-0 items-center transition-transform duration-100${
    row.collapsed ? "" : " rotate-90"
  }`;
  appendIcon(chevron, "chevron-right", 12);
  const folderIcon = document.createElement("span");
  folderIcon.className = "flex shrink-0 items-center";
  appendIcon(folderIcon, "folder", 12);
  const label = document.createElement("span");
  label.className = "min-w-0 truncate";
  label.textContent = row.label;
  const count = document.createElement("span");
  count.className =
    "ml-auto shrink-0 rounded-full bg-[var(--sat-surface-3)] px-1.5 sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
  count.textContent = String(row.count);
  button.append(chevron, folderIcon, label, count);
  root.appendChild(button);
}

function renderNote(
  root: HTMLElement,
  store: DisposableStore,
  row: Extract<BacklinksRow, { kind: "note" }>,
  callbacks: BacklinkRowCallbacks,
): void {
  const stem = stemOf(row.entry.path);
  const count = row.entry.mentions.length;
  const wrap = document.createElement("div");
  wrap.className = "flex h-full items-center gap-0.5 pr-1.5 pl-1";

  const toggle = mountButton(store, {
    type: "button",
    ariaLabel: `${row.expanded ? "Collapse" : "Expand"} mentions in ${stem}`,
    attributes: { "aria-expanded": String(row.expanded) },
    className:
      "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
    onClick: () => callbacks.onToggleNote(row.entry.path),
  });
  const chevron = document.createElement("span");
  chevron.className = `flex items-center transition-transform duration-100${
    row.expanded ? " rotate-90" : ""
  }`;
  appendIcon(chevron, "chevron-right", 12);
  toggle.appendChild(chevron);

  const open = mountButton(store, {
    type: "button",
    ariaLabel: `${stem}, ${count} mention${count === 1 ? "" : "s"}`,
    className:
      "inline-flex h-6 min-w-0 flex-1 cursor-pointer items-center justify-start gap-2 rounded-[var(--sat-radius-md)] px-1 sat-type-body font-normal text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
    onClick: () => callbacks.onOpenNote(row.entry.path),
  });
  const fileIcon = document.createElement("span");
  fileIcon.className = "flex shrink-0 items-center";
  appendIcon(fileIcon, "file-text", 13, ICON_CLASS, 1);
  const stemEl = document.createElement("span");
  stemEl.className = "min-w-0 flex-1 truncate text-left";
  stemEl.textContent = stem;
  const badge = document.createElement("span");
  badge.className =
    "shrink-0 rounded-full bg-[var(--sat-surface-3)] px-1.5 sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
  badge.textContent = String(count);
  const fullPath = document.createElement("span");
  fullPath.className = "sr-only";
  fullPath.textContent = row.entry.path;
  open.append(fileIcon, stemEl, fullPath, badge);
  mountTooltip(store, stemEl, row.entry.path);

  wrap.append(toggle, open);
  root.appendChild(wrap);
}

function renderMention(
  root: HTMLElement,
  store: DisposableStore,
  row: Extract<BacklinksRow, { kind: "mention" }>,
  callbacks: BacklinkRowCallbacks,
): void {
  const outer = document.createElement("div");
  outer.className = "flex h-full items-center pl-3";
  const inner = document.createElement("div");
  inner.className =
    "flex h-6 w-full items-center border-l border-[var(--sat-layout-border)] pl-2";
  const button = mountButton(store, {
    type: "button",
    ariaLabel: `${row.entry.name} line ${row.mention.line}: ${row.mention.excerpt}`,
    className:
      "inline-flex h-6 w-full cursor-pointer items-center justify-start gap-2 rounded-[var(--sat-radius-sm)] px-1 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => callbacks.onOpenNote(row.entry.path, row.mention.line),
  });
  const line = document.createElement("span");
  line.className =
    "w-7 shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-faint)]";
  line.textContent = `L${row.mention.line}`;
  const excerpt = document.createElement("span");
  excerpt.className = "min-w-0 flex-1 truncate text-left";
  appendHighlighted(excerpt, row.mention.excerpt, row.mention.matchText);
  button.append(line, excerpt);
  mountTooltip(
    store,
    excerpt,
    `${row.entry.name} · line ${row.mention.line}`,
  );
  inner.appendChild(button);
  outer.appendChild(inner);
  root.appendChild(outer);
}

function renderMoreMentions(
  root: HTMLElement,
  store: DisposableStore,
  row: Extract<BacklinksRow, { kind: "more-mentions" }>,
  callbacks: BacklinkRowCallbacks,
): void {
  const outer = document.createElement("div");
  outer.className = "flex h-full items-center pl-3";
  const inner = document.createElement("div");
  inner.className =
    "flex h-6 w-full items-center border-l border-[var(--sat-layout-border)] pl-2";
  const button = mountButton(store, {
    type: "button",
    ariaLabel: `+${row.hiddenCount} more mentions`,
    className:
      "inline-flex h-6 cursor-pointer items-center justify-start rounded-[var(--sat-radius-sm)] px-1 sat-type-label font-normal text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => callbacks.onShowAllMentions(row.entry.path),
  });
  button.textContent = `+${row.hiddenCount} more mentions`;
  inner.appendChild(button);
  outer.appendChild(inner);
  root.appendChild(outer);
}

function renderHint(root: HTMLElement): void {
  const outer = document.createElement("div");
  outer.className = "flex h-full items-center pl-3";
  const text = document.createElement("p");
  text.className =
    "flex h-6 w-full items-center border-l border-[var(--sat-layout-border)] pl-3 sat-type-label italic text-[var(--sat-text-muted)]";
  text.textContent = "Linked in frontmatter";
  outer.appendChild(text);
  root.appendChild(outer);
}

function renderEmpty(root: HTMLElement, message: string): void {
  const text = document.createElement("p");
  text.className =
    "flex h-full items-center pl-5 sat-type-label text-[var(--sat-text-muted)]";
  text.textContent = message;
  root.appendChild(text);
}

function renderUnlinked(
  root: HTMLElement,
  store: DisposableStore,
  row: Extract<BacklinksRow, { kind: "unlinked" }>,
  callbacks: BacklinkRowCallbacks,
  view: BacklinkRowViewState,
): void {
  const outer = document.createElement("div");
  outer.className = "flex h-full items-center gap-1 pl-3";
  const inner = document.createElement("div");
  inner.className =
    "flex h-6 min-w-0 flex-1 items-center border-l border-[var(--sat-layout-border)] pl-2";
  const open = mountButton(store, {
    type: "button",
    ariaLabel: `${row.entry.name} line ${row.mention.line}: ${row.mention.excerpt}`,
    className:
      "inline-flex h-6 min-w-0 flex-1 cursor-pointer items-center justify-start gap-2 rounded-[var(--sat-radius-sm)] px-1 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: () => callbacks.onOpenNote(row.entry.path, row.mention.line),
  });
  const line = document.createElement("span");
  line.className =
    "w-7 shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-faint)]";
  line.textContent = `L${row.mention.line}`;
  const excerpt = document.createElement("span");
  excerpt.className = "min-w-0 flex-1 truncate text-left";
  appendHighlighted(excerpt, row.mention.excerpt, row.mention.matchText);
  open.append(line, excerpt);
  mountTooltip(
    store,
    excerpt,
    `${row.entry.name} · line ${row.mention.line}`,
  );
  inner.appendChild(open);

  const key = `${row.entry.path}:${row.mention.line}`;
  const linking = view.linkingKeys.has(key);
  const link = mountButton(store, {
    type: "button",
    ariaLabel: `Link mention in ${row.entry.name}`,
    disabled: !row.mention.matchText || linking,
    className:
      "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[var(--sat-surface-3)] px-1.5 sat-type-label font-normal text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-60",
    onClick: () => callbacks.onLinkMention(row.entry, row.mention),
  });
  if (linking) {
    link.appendChild(spinnerElement());
  } else {
    appendIcon(link, "link-plus", 13);
  }
  if (row.mention.matchText) {
    const label = document.createElement("span");
    label.className = "whitespace-nowrap";
    label.textContent = row.mention.matchText;
    link.appendChild(label);
  }
  mountTooltip(store, link, "Link mention");
  outer.append(inner, link);
  root.appendChild(outer);
}

/**
 * Build one stable row element whose contents are rebuilt on each `update`
 * with all primitive controls and tooltip portals owned by the row.
 */
export function createBacklinksRowElement(
  callbacks: BacklinkRowCallbacks,
): BacklinkRowHandle {
  const element = document.createElement("div");
  element.className = "h-full w-full";
  let store = new DisposableStore();
  let disposed = false;

  const clear = () => {
    store.dispose();
    store = new DisposableStore();
    element.replaceChildren();
  };

  return {
    element,
    update(row, view) {
      if (disposed) return;
      clear();
      switch (row.kind) {
        case "section":
          renderSection(element, store, row, callbacks);
          break;
        case "folder":
          renderFolder(element, store, row, callbacks);
          break;
        case "note":
          renderNote(element, store, row, callbacks);
          break;
        case "mention":
          renderMention(element, store, row, callbacks);
          break;
        case "more-mentions":
          renderMoreMentions(element, store, row, callbacks);
          break;
        case "hint":
          renderHint(element);
          break;
        case "empty":
          renderEmpty(element, row.message);
          break;
        case "unlinked":
          renderUnlinked(element, store, row, callbacks, view);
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
