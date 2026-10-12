import { parseTableSource } from "./model";

/** Serialize a markdown table to RFC 4180 CSV: quote cells holding a comma, quote, or newline. */
export function tableToCsv(raw: string): string | null {
  const model = parseTableSource(raw);
  if (!model) return null;

  return model.rows
    .map((row) =>
      row
        .map((cell) => {
          const clean = cell.trim();
          return clean.includes('"') ||
            clean.includes(",") ||
            clean.includes("\n")
            ? `"${clean.replace(/"/g, '""')}"`
            : clean;
        })
        .join(","),
    )
    .join("\r\n");
}
