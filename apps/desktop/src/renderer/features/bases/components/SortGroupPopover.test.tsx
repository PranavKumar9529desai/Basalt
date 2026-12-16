import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseResult } from "../types";
import { SortPopover } from "./SortGroupPopover";

const result = {
  properties: [
    { id: "file.name", label: "Title", icon: "tag" },
    { id: "status", label: "Status", icon: "tag" },
  ],
  columns: [
    { id: "file.name", name: "File name", kind: "text", editable: false },
    { id: "status", name: "Status", kind: "text", editable: true },
  ],
} as unknown as BaseResult;

describe("SortPopover direction labels", () => {
  afterEach(() => {
    cleanup();
  });

  it("names each direction toggle with the spec template for both directions", async () => {
    render(
      <SortPopover
        result={result}
        activeSort={[
          { property: "file.name", direction: "asc" },
          { property: "status", direction: "desc" },
        ]}
        patch={vi.fn().mockResolvedValue(null)}
        onNotice={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Sort/ }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Toggle sort direction for file.name (currently ascending)",
        }),
      ).toBeTruthy(),
    );
    expect(
      screen.getByRole("button", {
        name: "Toggle sort direction for status (currently descending)",
      }),
    ).toBeTruthy();
  });

  it("does not offer a Manual sort option", async () => {
    render(
      <SortPopover
        result={result}
        activeSort={[]}
        patch={vi.fn().mockResolvedValue(null)}
        onNotice={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Sort/ }));

    await waitFor(() => expect(screen.getByText("Status")).toBeInTheDocument());
    expect(screen.queryByText("Manual")).toBeNull();
    expect(screen.queryByText(/Folders first/)).toBeNull();
  });
});
