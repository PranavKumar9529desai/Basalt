# T1: Advanced Tables — Spreadsheet Formulas, Column Reordering, Sorting & CSV Export

Part of #31

- **Type**: task
- **Status**: closed (completed in `Basalt-wt3` on `feat/obsidian-parity`, commits `c6f5f3ff` + `e44ce6e8` — DO NOT TOUCH in `Basalt-wt4`)
- **Blocked by**: none

## Question

Bring Basalt's markdown table editing to parity with `tgrosinger/advanced-tables-obsidian` (3.27M downloads) without regressing sub-16ms typing latency: formulas (`<!-- TBLFM: ... -->`), move-column left/right, sort-by-column, CSV export.

## Context

**Upstream behavior.** Advanced Tables gives Excel-like editing over plain markdown tables: Tab/Shift-Tab/Enter navigation, auto-format/pipe-pad, add/remove/move rows AND columns, set alignment, sort rows by the cursor column, spreadsheet formulas evaluated from a trailing `<!-- TBLFM: $4=$2+$3 -->` comment, export to CSV, and a table-controls sidebar.

**Basalt reality (verified 2026-10-12).** Markdown table editing lives ONLY in the frontend (`packages/editor/src/input/`), NOT in `crates/basalt-tables` (that crate is the Dataview DQL query engine — the name collision is the root of the false "native" claim):
- `table-source.ts` — `TableSource { lines, rows: string[][], alignments[], colCount }`, `parseTableSource`, `serializeTableSource`, `padCells`.
- `table-mutations.ts` — insert/delete row, update cell text, row move up/down.
- `table-columns.ts` — insert/delete column only. NO move-column.
- `table-navigation.ts` — CM6 keymap Tab/Shift-Tab/Enter, Mod-Shift-Up/Down row move, Mod-Shift-L/C/R alignment.
- `table-chrome.ts` — Live Preview ghost `+` buttons.
- `apps/desktop/src/renderer/shared/commands/tableCommands.tsx` — 6 palette commands (insert/delete row/col only).
- Missing entirely: formula parser/evaluator, numeric/natural column sort, column reorder, CSV serializer.

## Architecture — new files, not bloat

Do NOT append everything to `table-mutations.ts`. Create a `packages/editor/src/tables/` sub-package (or `src/input/tables/` if a move is too disruptive — decide in-ticket and document it):

```
packages/editor/src/tables/
  model.ts        # re-export TableSource + parse/serialize (moved from table-source.ts, thin shim left behind)
  columns.ts      # insert/delete (moved) + NEW moveColumn(raw, colIdx, delta)
  sort.ts         # NEW sortRowsByColumn(raw, colIdx, ascending)
  export.ts       # NEW tableToCsv(raw) — RFC 4180
  formula/
    parse.ts      # NEW TBLFM comment parser: rules split on ::, target/expr split on =
    coords.ts     # NEW $C / @R$C / range resolver (1-based, negative offsets)
    eval.ts       # NEW evaluator: sum/mean/min/max/count + arithmetic
```

Keep every function pure (`string -> MutationResult | null`), zero CM6 imports below the keymap/commands layer. `table-navigation.ts` and `tableCommands.tsx` become thin callers.

## What exactly needs to be done

- [ ] `moveColumn(raw, colIdx, -1 | +1)`: swap cells in every row + swap alignments; null on out-of-range; cursor lands in moved column.
- [ ] `sortRowsByColumn(raw, colIdx, ascending)`: header fixed; body sorted numeric-first (strip currency/percent, `Number()`), fallback `Intl.Collator({ numeric: true })`; stable for equal keys.
- [ ] `tableToCsv(raw)`: RFC 4180 quoting (wrap on comma/quote/newline, double internal quotes), `\r\n` line endings; expose as `table:copy-as-csv` command.
- [ ] `evaluateTableFormulas(docText)`: parse trailing `<!-- TBLFM: ... -->`, resolve `$C`/`@R$C`/ranges against `TableSource`, evaluate `sum/mean/min/max/count` + `+-*/`, write results back, preserve the comment line.
- [ ] Wire keybindings + palette: move-column (Alt-Shift-Left/Right or Obsidian-equivalent), sort-asc/desc by cursor column, evaluate-formulas, copy-as-CSV.
- [ ] Characterization tests per module: column move round-trip, `$10/$2/$100` numeric sort, CSV quoting edge cases, `sum($2..$5)` formula fixture.

## References (primary sources — read before coding)

- Plugin repo: https://github.com/tgrosinger/advanced-tables-obsidian
- README (feature list + hotkey table): https://raw.githubusercontent.com/tgrosinger/advanced-tables-obsidian/main/README.md
- Help doc (formulas + sort semantics): https://raw.githubusercontent.com/tgrosinger/advanced-tables-obsidian/main/docs/help.md
- Formula engine library: https://github.com/tgrosinger/md-advanced-tables
- Formula syntax doc: https://github.com/tgrosinger/md-advanced-tables/blob/main/docs/formulas.md
- npm package: https://www.npmjs.com/package/@tgrosinger/md-advanced-tables
- Basalt seams: `packages/editor/src/input/table-source.ts`, `table-columns.ts`, `table-mutations.ts`, `table-navigation.ts`, `apps/desktop/src/renderer/shared/commands/tableCommands.tsx`

## Search terms for the agent

- `tgrosinger advanced-tables-obsidian README hotkeys`
- `tgrosinger md-advanced-tables formulas.md TBLFM syntax`
- `md-advanced-tables sort rows by column numeric natural`
- `md-advanced-tables transpose move column implementation`
- `obsidian advanced tables export CSV implementation`

## Acceptance

- Column move/sort/CSV/formula each covered by a unit test that fails before, passes after; full `packages/editor` table test module green; no keymap regression (Tab/Enter still nav); typing latency unaffected (pure functions, no per-keystroke allocation growth).

## Resolution

Resolved in `Basalt-wt3` (`feat/obsidian-parity`, commits `c6f5f3ff`, `e44ce6e8`, GitHub Issue #32 closed). Implemented in `packages/editor/src/tables/`.
