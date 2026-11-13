/**
 * Source model for raw markdown table text: parse to TableSource and back.
 * Pure functions, no CM6 dependency; every mutation returns MutationResult
 * (new text + cursor offset). Row ops live in rows.ts, column ops in
 * columns.ts, navigation (CM6) in navigation.ts.
 */

export interface TableSource {
  /** Raw lines: header, delimiter, body rows. */
  lines: string[];
  /** Cell content per row (header + body), excluding delimiter. */
  rows: string[][];
  /** Column alignments parsed from the delimiter row. */
  alignments: ("left" | "center" | "right" | "none")[];
  /** Number of columns (from header). */
  colCount: number;
}

export type Alignment = "left" | "center" | "right" | "none";

export interface MutationResult {
  text: string;
  /** Cursor offset within the new table text (0-based). */
  cursor: number;
}

export interface TableBlockModel {
  /** Raw markdown table text. */
  raw: string;
  /** Parsed header row cells. */
  headers: string[];
  /** Parsed body rows, each an array of cell strings. */
  body: string[][];
  /** Column alignments parsed from the delimiter row. */
  alignments: TableSource["alignments"];
  /** Whether this table is currently forced into raw Markdown mode. */
  /** Whether the current render mode is live preview. */
  isLive: boolean;
  /** Document positions. */
  from: number;
  to: number;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

function splitCells(line: string): string[] {
  const trimmed = line.replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let current = "";
  let insideWikilink = 0;
  let insideCode = false;

  for (let i = 0; i < trimmed.length; i++) {
    const char = trimmed[i];

    // GFM's only cell-level escape is `\|`. Every other backslash belongs to
    // the cell content (LaTeX commands, markdown escapes) and must survive;
    // dropping it would turn `\frac` into `frac` before the inline parser sees it.
    if (char === "\\" && trimmed[i + 1] === "\\") {
      // `\\` is an escaped backslash, so a following `|` is a delimiter.
      current += "\\";
      i++;
      continue;
    }
    if (char === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i++;
      continue;
    }
    if (char === "\\") {
      current += "\\";
      continue;
    }

    if (char === "`") {
      insideCode = !insideCode;
      current += char;
      continue;
    }

    if (!insideCode) {
      if (char === "[" && trimmed[i + 1] === "[") {
        insideWikilink++;
        current += "[[";
        i++;
        continue;
      }
      if (char === "]" && trimmed[i + 1] === "]") {
        insideWikilink = Math.max(0, insideWikilink - 1);
        current += "]]";
        i++;
        continue;
      }
    }

    if (char === "|" && insideWikilink === 0 && !insideCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  cells.push(current.trim());
  return cells;
}

function detectAlignment(cell: string): "left" | "center" | "right" | "none" {
  const t = cell.trim();
  const left = t.startsWith(":");
  const right = t.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return "none";
}

function alignmentChar(a: "left" | "center" | "right" | "none"): string {
  switch (a) {
    case "left":
      return ":---";
    case "center":
      return ":---:";
    case "right":
      return "---:";
    case "none":
      return "---";
  }
}

/** Parse raw table markdown into a structured representation. */
export function parseTableSource(raw: string): TableSource | null {
  const lines = raw.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;

  const headers = splitCells(lines[0]);
  if (headers.length === 0) return null;
  const alignments = splitCells(lines[1]).map(detectAlignment);
  while (alignments.length < headers.length) alignments.push("none");

  const rows: string[][] = [headers];
  for (let i = 2; i < lines.length; i++) {
    rows.push(splitCells(lines[i]));
  }

  return { lines, rows, alignments, colCount: headers.length };
}

export function padCells(cells: string[], colCount: number): string[] {
  const result = [...cells];
  while (result.length < colCount) result.push("");
  return result.slice(0, colCount);
}

/** A cell's literal text back to GFM source: a bare `|` would split columns. */
function serializeCell(cell: string): string {
  return cell.replace(/\|/g, "\\|");
}

/** Serialize a TableSource back to markdown text. */
export function serializeTableSource(model: TableSource): string {
  const { rows, alignments, colCount } = model;

  const headerLine =
    "| " + padCells(rows[0], colCount).map(serializeCell).join(" | ") + " |";
  const delimLine =
    "| " + padCells(alignments.map(alignmentChar), colCount).join(" | ") + " |";

  const bodyLines = rows
    .slice(1)
    .map(
      (r) =>
        "| " + padCells(r, colCount).map(serializeCell).join(" | ") + " |",
    );

  return [headerLine, delimLine, ...bodyLines].join("\n");
}

export function parseMarkdownTable(raw: string): {
  headers: string[];
  body: string[][];
  alignments: TableSource["alignments"];
} {
  const source = parseTableSource(raw);
  if (!source) return { headers: [], body: [], alignments: [] };

  return {
    headers: source.rows[0] ?? [],
    body: source.rows.slice(1),
    alignments: source.alignments,
  };
}
