import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { BaseResult } from "../types";
import { TableBody } from "./TableBody";

/** Regression: data rows are Buttons, whose variant injects gap and padding.
 *  The header grid has neither, so every column after the first rendered to
 *  the right of its own label. Header and row must share the same grid geometry. */
describe("TableBody column alignment", () => {
  it("gives the header and a data row identical grid geometry", () => {
    const columns: BaseResult["columns"] = [
      { id: "file.name", name: "File name", kind: "text" },
      { id: "created_at", name: "created_at", kind: "date" },
    ];
    const virtualizer = {
      getVirtualItems: () => [{ index: 0, size: 28, start: 0, key: 0 }],
      getTotalSize: () => 28,
    };
    const { container } = render(
      <TableBody
        items={[{ kind: "row", key: "row-0", row: { path: "a.md", cells: {}, group: null } }]}
        virtualizer={virtualizer as never}
        columns={columns}
        gridTemplateColumns="minmax(180px, 1fr) minmax(120px, 1fr)"
        onRowClick={() => {}}
        onCellClick={() => {}}
      />,
    );

    const header = container.querySelector('[class*="sticky"]') as HTMLElement;
    const row = screen.getByRole("button") as HTMLElement;
    expect(header.style.gridTemplateColumns).toBe(row.style.gridTemplateColumns);
    expect(header.style.columnGap).toBe(row.style.columnGap);
    expect(row.style.padding).toBe("0px");
  });
});
