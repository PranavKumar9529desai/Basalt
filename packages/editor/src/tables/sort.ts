import {
  parseTableSource,
  serializeTableSource,
  type MutationResult,
  type TableSource,
} from "./model";

/**
 * Sort table body rows by a column, header fixed. Cells containing digits
 * sort numerically (currency/percent stripped: `$10` < `$100`); text sorts
 * with a numeric-aware collator (`file2` < `file10`). `Array.sort` is stable,
 * so equal keys keep their original order.
 */
export function sortRowsByColumn(
  raw: string,
  colIdx: number,
  ascending: boolean = true,
): MutationResult | null {
  const model = parseTableSource(raw);
  if (!model || model.rows.length <= 2) return null;
  if (colIdx < 0 || colIdx >= model.colCount) return null;

  const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
  });

  const sorted = model.rows.slice(1).sort((rowA, rowB) => {
    const valA = (rowA[colIdx] || "").trim();
    const valB = (rowB[colIdx] || "").trim();

    const hasDigitsA = /\d/.test(valA);
    const hasDigitsB = /\d/.test(valB);
    const numA = hasDigitsA ? Number(valA.replace(/[^0-9.-]+/g, "")) : NaN;
    const numB = hasDigitsB ? Number(valB.replace(/[^0-9.-]+/g, "")) : NaN;
    const bothNumeric = !Number.isNaN(numA) && !Number.isNaN(numB);

    const cmp = bothNumeric ? numA - numB : collator.compare(valA, valB);

    return ascending ? cmp : -cmp;
  });

  const newModel: TableSource = { ...model, rows: [model.rows[0], ...sorted] };
  return { text: serializeTableSource(newModel), cursor: 0 };
}
