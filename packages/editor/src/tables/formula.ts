import {
  padCells,
  parseTableSource,
  serializeTableSource,
  type MutationResult,
  type TableSource,
} from "./model";

/**
 * Spreadsheet formulas for markdown tables (`md-advanced-tables` semantics).
 * A `<!-- TBLFM: $3=$1+$2 :: @4$1=sum($1..$3) -->` comment after a table
 * assigns computed values to cells. Coordinates are 1-based; row 1 is the
 * header, `@-1` the last row. `$C` = current row, `@R$C` = pinned row.
 * Ranges `$A..$B` span the current row; `@R1$C1..@R2$C2` span a block.
 * Aggregates skip empty/non-numeric cells; a bare ref in arithmetic reads 0.
 * Rules whose result is NaN leave the cell untouched (header labels survive).
 */

interface Coord {
  /** 0-based row into model.rows, or CURRENT_ROW for "current row". */
  row: number;
  /** 0-based column. */
  col: number;
}

const CURRENT_ROW = -1;

function numericValue(text: string): number | null {
  const t = text.trim();
  if (t === "") return null;
  const n = Number(t.replace(/[^0-9.-]+/g, ""));
  return Number.isNaN(n) ? null : n;
}

/** Resolve a ref against (model, currentRow). */
function lookup(
  model: TableSource,
  currentRow: number,
  c: Coord,
): number | null {
  const rowIdx = c.row === CURRENT_ROW ? currentRow : resolveRow(model, c.row);
  const row = padCells(model.rows[rowIdx] ?? [], model.colCount);
  return numericValue(row[c.col] ?? "");
}

/** All numeric values in an inclusive block (row-major). */
function blockValues(
  model: TableSource,
  currentRow: number,
  a: Coord,
  b: Coord,
): number[] {
  const rowA = a.row === CURRENT_ROW ? currentRow : resolveRow(model, a.row);
  const rowB = b.row === CURRENT_ROW ? currentRow : resolveRow(model, b.row);
  const colA = Math.min(a.col, b.col);
  const colB = Math.max(a.col, b.col);
  const out: number[] = [];
  for (let r = Math.min(rowA, rowB); r <= Math.max(rowA, rowB); r++) {
    const row = padCells(model.rows[r] ?? [], model.colCount);
    for (let c = colA; c <= colB; c++) {
      const v = numericValue(row[c] ?? "");
      if (v !== null) out.push(v);
    }
  }
  return out;
}

type Token =
  | { k: "num"; v: number }
  | { k: "ref"; c: Coord }
  | { k: "range"; a: Coord; b: Coord }
  | { k: "fn"; name: string }
  | { k: "op"; v: string }
  | { k: "comma" }
  | { k: "lp" }
  | { k: "rp" };

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  const peek = () => expr[i];
  while (i < expr.length) {
    const ch = peek();
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^[0-9]*\.?[0-9]+/.exec(expr.slice(i));
      if (!m) return null;
      tokens.push({ k: "num", v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (ch === "@" || ch === "$") {
      const coord = (j: number): [Coord, number] | null => {
        // j at '@' or '$'; returns [coord, next index]
        let row = CURRENT_ROW;
        let k = j;
        if (expr[k] === "@") {
          const m = /^-?([0-9]+)/.exec(expr.slice(k + 1));
          if (!m) return null;
          const n = Number(m[1]);
          row = expr[k + 1] === "-" ? -n : (n > 0 ? n - 1 : n);
          k += 1 + m[0].length;
        }
        if (expr[k] !== "$") return null;
        const m = /^([0-9]+)/.exec(expr.slice(k + 1));
        if (!m) return null;
        return [{ row, col: Number(m[1]) - 1 }, k + 1 + m[0].length];
      };
      const first = coord(i);
      if (!first) return null;
      const [{ row, col }, j] = first;
      if (expr.slice(j, j + 2) === "..") {
        const second = coord(j + 2);
        if (!second) return null;
        tokens.push({ k: "range", a: { row, col }, b: second[0] });
        i = second[1];
      } else {
        tokens.push({ k: "ref", c: { row, col } });
        i = j;
      }
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      const m = /^[a-zA-Z]+/.exec(expr.slice(i));
      tokens.push({ k: "fn", name: m![0].toLowerCase() });
      i += m![0].length;
      continue;
    }
    if (ch === "(") {
      tokens.push({ k: "lp" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ k: "rp" });
      i++;
      continue;
    }
    if ("+-*/".includes(ch)) {
      tokens.push({ k: "op", v: ch });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ k: "comma" });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

/** Recursive-descent evaluator: expr := term (('+'|'-') term)*, term := factor (('*'|'/') factor)*. */
function evaluate(
  tokens: Token[],
  model: TableSource,
  currentRow: number,
): number | null {
  let pos = 0;
  const expr = (): number | null => {
    let v = term();
    for (;;) {
      const next = tokens[pos];
      if (next?.k !== "op" || (next.v !== "+" && next.v !== "-")) break;
      pos++;
      const rhs = term();
      if (v === null || rhs === null) return null;
      v = next.v === "+" ? v + rhs : v - rhs;
    }
    return v;
  };
  const term = (): number | null => {
    let v = factor();
    for (;;) {
      const next = tokens[pos];
      if (next?.k !== "op" || (next.v !== "*" && next.v !== "/")) break;
      pos++;
      const rhs = factor();
      if (v === null || rhs === null) return null;
      v = next.v === "*" ? v * rhs : v / rhs;
    }
    return v;
  };
  const factor = (): number | null => {
    const t = tokens[pos++];
    if (!t) return null;
    if (t.k === "num") return t.v;
    if (t.k === "ref") return lookup(model, currentRow, t.c) ?? 0;
    if (t.k === "range") {
      const vals = blockValues(model, currentRow, t.a, t.b);
      return vals.reduce((a, b) => a + b, 0);
    }
    if (t.k === "op" && t.v === "-") {
      const v = factor();
      return v === null ? null : -v;
    }
    if (t.k === "fn") {
      if (tokens[pos]?.k !== "lp") return null;
      pos++;
      const vals: number[] = [];
      if (tokens[pos]?.k !== "rp") {
        for (;;) {
          // Aggregate arguments expand to value lists: a range pushes each
          // cell, a ref pushes one; numbers push literally.
          const a = tokens[pos];
          if (!a) return null;
          if (a.k === "range") {
            vals.push(...blockValues(model, currentRow, a.a, a.b));
            pos++;
          } else if (a.k === "ref") {
            vals.push(lookup(model, currentRow, a.c) ?? 0);
            pos++;
          } else {
            const v = expr();
            if (v === null) return null;
            vals.push(v);
          }
          if (tokens[pos]?.k === "rp") break;
          // fn args are comma-separated.
          if (tokens[pos]?.k !== "comma") return null;
          pos++;
        }
      }
      if (tokens[pos]?.k !== "rp") return null;
      pos++;
      switch (t.name) {
        case "sum":
          return vals.reduce((a, b) => a + b, 0);
        case "mean":
          return vals.length === 0 ? null : vals.reduce((a, b) => a + b, 0) / vals.length;
        case "min":
          return vals.length === 0 ? null : Math.min(...vals);
        case "max":
          return vals.length === 0 ? null : Math.max(...vals);
        case "count":
          return vals.length;
        default:
          return null;
      }
    }
    if (t.k === "lp") {
      const v = expr();
      if (tokens[pos]?.k !== "rp") return null;
      pos++;
      return v;
    }
    return null;
  };
  const result = expr();
  return pos === tokens.length ? result : null;
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Number.isInteger(n)) return n.toString();
  return n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}

/** Parse `target=expression`; target is `$C` or `@R$C`. */
function parseTarget(target: string): Coord | null {
  let m = /^\$([0-9]+)$/.exec(target.trim());
  if (m) return { row: CURRENT_ROW, col: Number(m[1]) - 1 };
  m = /^@(-?[0-9]+)\$([0-9]+)$/.exec(target.trim());
  if (m) {
    const r = Number(m[1]);
    return { row: r > 0 ? r - 1 : r, col: Number(m[2]) - 1 };
  }
  return null;
}

/** Resolve a possibly-negative row index to model.rows (header = 1). */
function resolveRow(model: TableSource, row: number): number {
  if (row >= 0) return row;
  return model.rows.length + row;
}

/**
 * Evaluate `<!-- TBLFM: ... -->` formulas for the table in `rawWithComment`
 * and return the rewritten text (comment preserved). Non-numeric or
 * unparseable rules leave their cells untouched.
 */
export function evaluateTableFormulas(
  rawWithComment: string,
): MutationResult | null {
  const match = /<!--\s*TBLFM:\s*([\s\S]+?)\s*-->/.exec(rawWithComment);
  if (!match) return null;

  const formulaStr = match[1];
  const tableText = rawWithComment.slice(0, match.index).trimEnd();
  const model = parseTableSource(tableText);
  if (!model) return null;

  const rules = formulaStr.split("::").map((r) => r.trim());
  const newRows = model.rows.map((r) => padCells(r, model.colCount));

  for (const rule of rules) {
    const eq = rule.indexOf("=");
    if (eq === -1) continue;
    const target = parseTarget(rule.slice(0, eq));
    const tokens = tokenize(rule.slice(eq + 1));
    if (!target || !tokens) continue;

    const rowsToFill =
      target.row === CURRENT_ROW
        ? newRows.map((_, i) => i + 1)
        : [resolveRow(model, target.row)];
    for (const r of rowsToFill) {
      if (r < 1 || r >= newRows.length) continue;
      const value = evaluate(tokens, { ...model, rows: newRows }, r);
      if (value === null || Number.isNaN(value)) continue;
      newRows[r][target.col] = formatNumber(value);
    }
  }

  const text = `${serializeTableSource({ ...model, rows: newRows })}\n${match[0]}`;
  return { text, cursor: 0 };
}
