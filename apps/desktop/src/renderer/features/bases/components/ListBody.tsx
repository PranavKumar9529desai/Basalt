import { invoke } from "@workspace/platform";
import { Button } from "@workspace/ui/components/ui/button";
import { formatCell } from "../lib/formatCell";
import type { BaseRow, BaseResult } from "../types";

export function ListBody({ rows, columns }: { rows: BaseRow[]; columns: BaseResult["columns"] }) {
  if (rows.length === 0) {
    return <div className="p-4 sat-type-compact text-[var(--sat-text-muted)]">No results.</div>;
  }
  return (
    <ul className="divide-y divide-[var(--sat-layout-border)]/60">
      {rows.map((row) => (
        <li key={row.path} className="py-1">
          <Button
            type="button"
            variant="ghost"
            className="w-full justify-start p-0"
            onClick={() => void invoke("open_note", { path: row.path })}
          >
            <span className="sat-type-label text-[var(--sat-text-primary)]">
              {formatCell(row.cells[columns[0]?.id ?? ""])}
            </span>
            <span className="flex-1 truncate text-[var(--sat-text-muted)] sat-type-compact">
              {columns
                .slice(1)
                .map((column) => formatCell(row.cells[column.id]))
                .filter(Boolean)
                .join(" · ")}
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
