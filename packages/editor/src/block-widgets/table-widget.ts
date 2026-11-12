import type { BlockSource, BlockWidgetSpec } from "./registry";
import { internalBlockCapabilities } from "./registry";
import { insertRowBelow, updateCellText } from "../tables/rows";
import { insertColumnRight } from "../tables/columns";
import { evaluateTableFormulas } from "../tables/formula";
import { parseMarkdownTable, type TableBlockModel } from "../tables/model";
import type { TableSource } from "../tables/model";
import { createBoundedCache } from "./cache";
import { TABLE_BLOCK_THEME } from "./table-theme";
import { tableRawModeField } from "./table-state";
import { buildTableElement, type TableRenderCallbacks } from "./table-render";
import { buildInteractiveChrome } from "./table-chrome";

// ---------------------------------------------------------------------------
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
// Split layout (ADR-031 §3): parsing → table-parse.ts, HTML → table-html.ts,
// theme → table-theme.ts, table DOM → table-render.ts, interactive chrome
// (code toggle, ghost col/row, zone tracking) → table-chrome.ts. This module
// owns the widget lifecycle: editing commits, pending-focus restore, and the
// BlockWidgetSpec.
// ---------------------------------------------------------------------------

// Re-exports from split modules (ADR-031 §3): the public surface of this module
// is unchanged — parsing lives in table-parse.ts, HTML building in table-html.ts,
// and the theme in table-theme.ts.
export type { TableBlockModel } from "../tables/model";

export { TABLE_BLOCK_THEME } from "./table-theme";

// ---------------------------------------------------------------------------
// Widget
// ---------------------------------------------------------------------------

let pendingTableFocus: { from: number; row: number; col: number } | null = null;

interface ParsedTable {
  headers: string[];
  body: string[][];
  alignments: TableSource["alignments"];
}

const tableParseCache = createBoundedCache<ParsedTable>(256, {
  contentKeyed: true,
});

function tableModel(source: BlockSource): TableBlockModel | null {
  const raw = source.text;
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
  reveal: "never",
  theme: [TABLE_BLOCK_THEME, tableRawModeField],
  mount: (source, ui) => {
    const model = tableModel(source);
    const wrapper = document.createElement("div");
    wrapper.className = "cm-table-block";
    if (!model) return { el: wrapper };

    const capabilities = internalBlockCapabilities(ui);
    // The table text is unchanged under DOM reuse, so the block length is a
    // constant; the kernel maps it to the live absolute span.
    const blockLength = source.to - source.from;
    const commit = (nextTableText: string): void => {
      let to = blockLength;
      let insert = nextTableText;
      // One line beyond the span, read through the kernel's capability.
      const nextLine = ui.lineAt(blockLength + 1);
      if (/^\s*<!--\s*TBLFM:/.test(nextLine.text)) {
        const evaluated = evaluateTableFormulas(
          `${nextTableText}\n${nextLine.text}`,
        );
        if (evaluated) {
          to = nextLine.to;
          insert = evaluated.text;
        }
      }
      ui.edit({ from: 0, to, insert });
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
      ui.host.resolveAsset,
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

    return {
      el: wrapper,
      update(nextSource) {
        // Same content ⇒ same DOM; only the span moved.
        model.from = nextSource.from;
        model.to = nextSource.to;
      },
    };
  },
};
