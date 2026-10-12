/**
 * Pure table API: model, row/column mutations, sorting, CSV export, TBLFM
 * formulas. CM6-free; the keymap lives in ./navigation and ships separately
 * (@workspace/editor/table-navigation) so pure consumers never bundle the
 * editor view.
 */
export {
  parseTableSource,
  serializeTableSource,
  padCells,
  type TableSource,
  type MutationResult,
  type Alignment,
} from "./model";
export {
  updateCellText,
  insertRowAbove,
  insertRowBelow,
  deleteRow,
  moveRowUp,
  moveRowDown,
  setAlignment,
} from "./rows";
export {
  insertColumnLeft,
  insertColumnRight,
  deleteColumn,
  moveColumn,
} from "./columns";
export { sortRowsByColumn } from "./sort";
export { tableToCsv } from "./csv";
export { evaluateTableFormulas } from "./formula";
