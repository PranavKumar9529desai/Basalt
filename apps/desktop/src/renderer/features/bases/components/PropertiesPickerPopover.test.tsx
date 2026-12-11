import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseResult } from "../types";
import { PropertiesPickerPopover } from "./PropertiesPickerPopover";

const result = {
  properties: [{ id: "status", label: "Status", icon: "tag" }],
  columns: [
    { id: "file.name", name: "File name", kind: "text", editable: false },
  ],
} as unknown as BaseResult;

describe("PropertiesPickerPopover", () => {
  afterEach(() => {
    cleanup();
  });

  it("names the property search exactly “Find or create property”", async () => {
    render(
      <PropertiesPickerPopover
        result={result}
        patch={vi.fn().mockResolvedValue(null)}
        onNotice={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Properties/ }));

    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: "Find or create property" }),
      ).toBeTruthy(),
    );
  });
});
