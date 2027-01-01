import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";

import { getDocumentBadge } from "../lib/documentBadge";
import type { ViewRegistryLike } from "../types";
import type { DockSearchRow } from "../lib/resultRows";
import {
  cleanMarkdownSnippet,
  exactTitleHighlights,
  queryMatchIndices,
  windowSnippet,
} from "../lib/searchText";
import type { Highlight, LineMatch } from "../types";

const MATCH_MARK_CLASS =
  "rounded-[2px] bg-[var(--sat-find-match)] px-0.5 font-medium text-[var(--sat-text-primary)]";

export interface DockRowRenderOptions {
  query: string;
  views?: ViewRegistryLike;
  showMoreContext: boolean;
  onToggleFile(path: string): void;
  onOpen(path: string, line?: number): void;
}

export interface DockRowRenderHandle {
  destroy(): void;
}

function appendHighlightRanges(
  parent: HTMLElement,
  text: string,
  highlights: readonly Highlight[],
  markClass: string,
): void {
  const windowed = windowSnippet(text, [...highlights]);
  let cursor = 0;
  for (const h of windowed.highlights) {
    const start = Math.max(cursor, Math.min(h.start, windowed.text.length));
    const end = Math.max(start, Math.min(h.end, windowed.text.length));
    if (start > cursor) {
      parent.append(document.createTextNode(windowed.text.slice(cursor, start)));
    }
    if (end > start) {
      const mark = document.createElement("span");
      mark.className = markClass;
      mark.textContent = windowed.text.slice(start, end);
      parent.append(mark);
    }
    cursor = end;
  }
  if (cursor < windowed.text.length) {
    parent.append(document.createTextNode(windowed.text.slice(cursor)));
  }
}

function appendQueryHighlights(
  parent: HTMLElement,
  text: string,
  query: string,
  markClass: string,
): void {
  const hits = queryMatchIndices(text, query);
  if (hits.length === 0) {
    parent.append(document.createTextNode(text));
    return;
  }
  let cursor = 0;
  let hitIndex = 0;
  let runStart = -1;
  let runHit = false;
  const flush = (end: number) => {
    if (end <= cursor) return;
    const chunk = text.slice(cursor, end);
    if (runHit) {
      const mark = document.createElement("span");
      mark.className = markClass;
      mark.textContent = chunk;
      parent.append(mark);
    } else {
      parent.append(document.createTextNode(chunk));
    }
    cursor = end;
  };
  for (let i = 0; i < text.length; i += 1) {
    const isHit = hits[hitIndex] === i;
    if (isHit) hitIndex += 1;
    if (runStart === -1) {
      runStart = i;
      runHit = isHit;
    } else if (isHit !== runHit) {
      flush(i);
      runStart = i;
      runHit = isHit;
    }
  }
  flush(text.length);
}

function appendSnippetContent(
  parent: HTMLElement,
  match: LineMatch,
  propertyOnly: boolean,
  query: string,
): void {
  if (propertyOnly) {
    parent.append(document.createTextNode("Matched by tag or property"));
    return;
  }
  const cleaned = cleanMarkdownSnippet(match.text);
  if (match.highlights.length > 0) {
    appendHighlightRanges(parent, match.text, match.highlights, MATCH_MARK_CLASS);
    return;
  }
  appendQueryHighlights(parent, cleaned || match.text, query, MATCH_MARK_CLASS);
}

function buildFileHeaderRow(
  row: Extract<DockSearchRow, { kind: "file-header" }>,
  options: DockRowRenderOptions,
  controls: Array<VanillaControl<VanillaButtonOptions>>,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className =
    "flex h-[26px] items-center gap-0.5 rounded-[var(--sat-radius-sm)] px-1 sat-type-compact select-none hover:bg-[var(--sat-surface-2)]";

  const chevron = mountVanillaButton({
    type: "button",
    ariaLabel: row.collapsed ? "Expand file matches" : "Collapse file matches",
    className:
      "h-5 w-5 shrink-0 p-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
    onClick: (event) => {
      event?.stopPropagation();
      options.onToggleFile(row.file.path);
    },
  });
  const chevronIcon = createIconSvg(
    row.collapsed ? "chevron-right" : "chevron-down",
    { size: 12 },
  );
  if (chevronIcon) chevron.element.appendChild(chevronIcon);
  controls.push(chevron);

  const open = mountVanillaButton({
    type: "button",
    className:
      "flex h-full min-w-0 flex-1 items-center justify-start gap-1.5 px-0.5 text-left font-normal hover:bg-transparent",
    attributes: { "data-dock-row-action": "true" },
    onClick: () => options.onOpen(row.file.path),
  });
  const icon = createIconSvg(
    options.views?.getIconForPath(row.file.path, row.file.leafKind) ??
      "file-text",
    {
      size: 14,
      stroke: 1.5,
      className: "shrink-0 text-[var(--sat-text-muted)]",
    },
  );
  if (icon) open.element.appendChild(icon);

  const title = document.createElement("span");
  title.className =
    "flex-1 truncate font-medium text-[var(--sat-text-primary)] sat-type-compact";
  const titleHighlights = exactTitleHighlights(row.file.title, options.query);
  if (titleHighlights.length > 0) {
    appendHighlightRanges(title, row.file.title, titleHighlights, MATCH_MARK_CLASS);
  } else {
    title.textContent = row.file.title;
  }
  open.element.appendChild(title);

  const badge = getDocumentBadge(row.file.path);
  if (badge) {
    const badgeEl = document.createElement("span");
    badgeEl.className =
      "shrink-0 sat-type-micro uppercase tracking-wide text-[var(--sat-text-muted)] opacity-70";
    badgeEl.textContent = badge;
    open.element.appendChild(badgeEl);
  }

  const count = document.createElement("span");
  count.className =
    "shrink-0 pr-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)]";
  count.textContent = String(row.file.matches.length);
  open.element.appendChild(count);
  controls.push(open);

  wrap.append(chevron.element, open.element);
  return wrap;
}

function buildMatchRow(
  row: Extract<DockSearchRow, { kind: "match" }>,
  options: DockRowRenderOptions,
  controls: Array<VanillaControl<VanillaButtonOptions>>,
): HTMLElement {
  const border = document.createElement("div");
  border.className =
    "border-l border-[var(--sat-layout-border)] pl-1.5";

  const button = mountVanillaButton({
    type: "button",
    className:
      "group/match flex h-auto min-h-[26px] w-full flex-col items-stretch justify-center rounded-[var(--sat-radius-sm)] px-1.5 py-0.5 text-left font-normal text-[var(--sat-text-muted)] transition-colors sat-type-compact hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-secondary)]",
    attributes: { "data-dock-row-action": "true" },
    onClick: () =>
      options.onOpen(
        row.file.path,
        row.propertyOnly ? 0 : row.match.lineNumber,
      ),
  });
  controls.push(button);

  const hasContext =
    !row.propertyOnly &&
    options.showMoreContext &&
    (row.match.contextBefore.length > 0 || row.match.contextAfter.length > 0);

  if (hasContext && row.match.contextBefore.length > 0) {
    const before = document.createElement("div");
    before.className =
      "w-full truncate sat-type-label text-[var(--sat-text-muted)] opacity-55";
    for (const context of row.match.contextBefore) {
      const line = document.createElement("div");
      line.className = "truncate";
      line.textContent =
        cleanMarkdownSnippet(context.text) || context.text;
      before.appendChild(line);
    }
    button.element.appendChild(before);
  }

  const main = document.createElement("div");
  main.className = "flex w-full min-w-0 items-center gap-2";
  const content = document.createElement("span");
  content.className = "min-w-0 flex-1 truncate";
  appendSnippetContent(
    content,
    row.match,
    row.propertyOnly,
    options.query,
  );
  main.appendChild(content);

  if (row.propertyOnly) {
    const tag = createIconSvg("tag", {
      size: 11,
      className: "shrink-0 text-[var(--sat-text-muted)] opacity-50",
    });
    if (tag) main.appendChild(tag);
  } else if (row.match.lineNumber > 0) {
    const lineNumber = document.createElement("span");
    lineNumber.className =
      "shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)] opacity-45 group-hover/match:opacity-80";
    lineNumber.textContent = String(row.match.lineNumber);
    main.appendChild(lineNumber);
  }
  button.element.appendChild(main);

  if (hasContext && row.match.contextAfter.length > 0) {
    const after = document.createElement("div");
    after.className =
      "w-full truncate sat-type-label text-[var(--sat-text-muted)] opacity-55";
    for (const context of row.match.contextAfter) {
      const line = document.createElement("div");
      line.className = "truncate";
      line.textContent =
        cleanMarkdownSnippet(context.text) || context.text;
      after.appendChild(line);
    }
    button.element.appendChild(after);
  }

  border.appendChild(button.element);
  return border;
}

/** Build one virtualized dock-search row into `rowEl` and return its teardown. */
export function renderDockRow(
  rowEl: HTMLDivElement,
  row: DockSearchRow,
  options: DockRowRenderOptions,
): DockRowRenderHandle {
  const controls: Array<VanillaControl<VanillaButtonOptions>> = [];
  rowEl.className = row.kind === "file-header" ? "group pt-1" : "pl-3.5 pr-0.5";
  rowEl.dataset.dockRow = row.kind;
  rowEl.dataset.dockRowKey = row.key;
  const content =
    row.kind === "file-header"
      ? buildFileHeaderRow(row, options, controls)
      : buildMatchRow(row, options, controls);
  rowEl.replaceChildren(content);
  return {
    destroy() {
      for (const control of controls) control.destroy();
      controls.length = 0;
      rowEl.replaceChildren();
    },
  };
}
