import { parseTableSource, type TableSource } from "../input/table-source";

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
  rawMode: boolean;
  /** Whether the current render mode is live preview. */
  isLive: boolean;
  /** Document positions. */
  from: number;
  to: number;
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
