import type { BlockUi } from "./contract";
import type { BlockSource, BlockWidgetSpec } from "./registry";
import { internalBlockCapabilities } from "./registry";
import { insertRowBelow, updateCellText } from "../tables/rows";
import { insertColumnRight } from "../tables/columns";
import { evaluateTableFormulas } from "../tables/formula";
import { parseMarkdownTable, type TableBlockModel } from "../tables/model";
import type { TableSource } from "../tables/model";
import { createBoundedCache } from "../lib/cache";
import { projectLine } from "../preview/container-prefix";
import { TABLE_BLOCK_THEME } from "./table-theme";
import { editSessionField } from "../preview/edit-session";
import { buildTableElement, type TableRenderCallbacks } from "../tables/render";
import { buildInteractiveChrome } from "./table-chrome";

// Table block widget — renders markdown tables as rich, interactive tables.
//
// In Live Preview:
// - Always rendered by default (no jarring text collapse on focus)
// - Hover/focus reveals top-right code toggle button (</>) to view raw Markdown
// - Hover/focus reveals + button on right to add a column
// - Hover/focus reveals + button at bottom to add a row
// - In-cell direct editing with Tab / Shift-Tab / Enter navigation
// - In Reading mode: clean, read-only rendered table
//
// Split layout: parsing → tables/model.ts, table DOM + cell markdown →
// tables/render.ts (cells render through `markdown/`), theme → table-theme.ts,
// interactive chrome (code toggle, ghost col/row, zone tracking) →
// table-chrome.ts. This module owns the widget lifecycle: editing commits,
// pending-focus restore, and the BlockWidgetSpec.

// Re-exports from split modules: the public surface of this module is
// unchanged — parsing lives in tables/model.ts, cell rendering in
// tables/render.ts, and the theme in table-theme.ts.
export type { TableBlockModel } from "../tables/model";

export { TABLE_BLOCK_THEME } from "./table-theme";

// Widget

let pendingTableFocus: { from: number; row: number; col: number } | null = null;

interface ParsedTable {
  headers: string[];
  body: string[][];
  alignments: TableSource["alignments"];
}

const tableParseCache = createBoundedCache<ParsedTable>(256, {
  contentKeyed: true,
});

interface CachedTableDom {
  el: HTMLElement;
  host: BlockUi<unknown>["host"];
  rebind: (nextSource: BlockSource, nextUi: BlockUi<unknown>) => void;
  update: (nextSource: BlockSource) => void;
}

const TABLE_DOM_CACHE_LIMIT = 24;
const tableDomCache = new Map<string, CachedTableDom>();

function cacheTableDom(key: string, entry: CachedTableDom): void {
  if (tableDomCache.has(key)) tableDomCache.delete(key);
  tableDomCache.set(key, entry);
  if (tableDomCache.size > TABLE_DOM_CACHE_LIMIT) {
    const oldest = tableDomCache.keys().next().value;
    if (oldest !== undefined) tableDomCache.delete(oldest);
  }
}

function tableModel(source: BlockSource): TableBlockModel | null {
  const raw = source.content;
  let parsed = tableParseCache.get(raw);
  if (!parsed) {
    parsed = parseMarkdownTable(raw);
    tableParseCache.set(raw, parsed);
  }
  const { headers, body, alignments } = parsed;
  if (headers.length === 0) return null;
  return {
    raw,
    headers,
    body,
    alignments,
    isLive: source.mode === "live",
    from: source.from,
    to: source.to,
  };
}

function focusCell(root: HTMLElement, row: number, col: number): void {
  const target = root.querySelector<HTMLElement>(
    `[data-row="${row}"][data-col="${col}"]`,
  );
  if (!target) return;
  target.focus();
  try {
    const range = document.createRange();
    range.selectNodeContents(target);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  } catch {
    // Fallback for jsdom or non-browser environments
  }
}

export const tableBlockSpec: BlockWidgetSpec = {
  id: "table-block",
  // A table in explicit raw mode is left to the code/raw handlers.
  claim: (probe) => probe.node === "Table" && !probe.raw,
  span: (source) => ({ from: source.from, to: source.to }),
  height: (source) => {
    const model = tableModel(source);
    if (!model) return 64;
    const rowCount = (model.body?.length ?? 1) + 1;
    return Math.max(64, rowCount * 36 + 24);
  },
  events: "own",
  editTrigger: "explicit",
  editSessionKind: "table",
  theme: [TABLE_BLOCK_THEME, editSessionField],
  mount: (source, ui) => {
    const cacheKey = `${source.mode}\0${source.prefix}\0${source.content}`;
    if (!pendingTableFocus) {
      const cached = tableDomCache.get(cacheKey);
      if (cached && !cached.el.isConnected && cached.host === ui.host) {
        tableDomCache.delete(cacheKey);
        tableDomCache.set(cacheKey, cached);
        cached.rebind(source, ui);
        return {
          el: cached.el,
          update: cached.update,
        };
      }
    }

    const model = tableModel(source);
    const wrapper = document.createElement("div");
    wrapper.className = "cm-table-block sat-prose";
    if (!model) return { el: wrapper };

    let activeSource = source;
    let activeUi = ui;
    // Prevent dead-zone drags in the empty padding around the table and place
    // the caret after the table when clicking that gutter directly (Obsidian
    // parity). Mousemove is left untouched so hybrid drag tracks across it.
    wrapper.addEventListener("pointerdown", (event) => {
      if (event.target === wrapper && event.button === 0) {
        event.preventDefault();
      }
    });
    wrapper.addEventListener("click", (event) => {
      if (event.target !== wrapper || event.button !== 0) return;
      const length = activeSource.to - activeSource.from;
      if (length >= 0) {
        activeUi.reveal(length);
      }
    });
    const capabilities = { ...internalBlockCapabilities(ui) };
    const commit = (nextTableText: string): void => {
      const blockLength = activeSource.to - activeSource.from;
      let to = blockLength;
      let content = nextTableText;
      // One line beyond the span, read through the kernel's capability. The
      // TBLFM comment is a continuation line inside a container (`> <!-- …`),
      // so project it before matching and re-prefix it through `activeSource.write`.
      const nextLine = activeUi.lineAt(blockLength + 1);
      const nextText = projectLine(activeSource.prefix, nextLine.text);
      if (/^\s*<!--\s*TBLFM:/.test(nextText)) {
        const evaluated = evaluateTableFormulas(
          `${nextTableText}\n${nextText}`,
        );
        if (evaluated) {
          to = nextLine.to;
          content = evaluated.text;
        }
      }
      activeUi.edit({ from: 0, to, insert: activeSource.write(content) });
    };

    const cbs: TableRenderCallbacks = {
      commitCell(row, col, text, nextFocus, root) {
        const result = updateCellText(model.raw, row, col, text);
        if (!result || result.text === model.raw) {
          if (nextFocus && root) {
            focusCell(root, nextFocus.row, nextFocus.col);
          }
          return;
        }
        if (nextFocus) {
          pendingTableFocus = {
            from: model.from,
            row: nextFocus.row,
            col: nextFocus.col,
          };
        }
        commit(result.text);
      },
      commitAndAppendRow(row, col, text, targetCol) {
        let currentRaw = model.raw;
        const oldText =
          row === 0
            ? (model.headers[col] ?? "")
            : (model.body[row - 1]?.[col] ?? "");
        if (text !== oldText) {
          const cellUpdate = updateCellText(currentRaw, row, col, text);
          if (cellUpdate) currentRaw = cellUpdate.text;
        }
        const appendRes = insertRowBelow(currentRaw, model.body.length);
        if (!appendRes) return;
        pendingTableFocus = {
          from: model.from,
          row: model.body.length + 1,
          col: targetCol,
        };
        commit(appendRes.text);
      },
      focusCell,
      onAddColumn() {
        const lastColIdx = model.headers.length - 1;
        const result = insertColumnRight(model.raw, lastColIdx);
        if (!result) return;
        pendingTableFocus = { from: model.from, row: 0, col: lastColIdx + 1 };
        commit(result.text);
      },
      onAddRow() {
        const lastRowIdx = model.body.length;
        const result = insertRowBelow(model.raw, lastRowIdx);
        if (!result) return;
        pendingTableFocus = { from: model.from, row: lastRowIdx + 1, col: 0 };
        commit(result.text);
      },
    };

    if (model.isLive) {
      wrapper.classList.add("cm-table-interactive");
    }

    const table = buildTableElement(
      model,
      ui.host,
      capabilities,
      wrapper,
      cbs,
    );

    const container = document.createElement("div");
    container.className = "cm-table-container";
    container.appendChild(table);

    // Live Preview interactive chrome
    if (model.isLive) {
      buildInteractiveChrome(model, capabilities, container, cbs);
    }

    wrapper.appendChild(container);

    // Restore pending focus if any
    if (
      model.isLive &&
      pendingTableFocus &&
      pendingTableFocus.from === model.from
    ) {
      const { row, col } = pendingTableFocus;
      pendingTableFocus = null;
      setTimeout(() => {
        focusCell(wrapper, row, col);
      }, 10);
    }

    const update = (nextSource: BlockSource) => {
      // Same content ⇒ same DOM; only the span moved.
      activeSource = nextSource;
      model.from = nextSource.from;
      model.to = nextSource.to;
    };

    cacheTableDom(cacheKey, {
      el: wrapper,
      host: ui.host,
      rebind(nextSource, nextUi) {
        activeUi = nextUi;
        Object.assign(capabilities, internalBlockCapabilities(nextUi));
        update(nextSource);
      },
      update,
    });

    return {
      el: wrapper,
      update,
    };
  },
};
