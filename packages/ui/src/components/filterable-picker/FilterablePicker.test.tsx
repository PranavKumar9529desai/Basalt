import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterablePicker } from "./FilterablePicker";
import type { PickerOption } from "./types";

function makeOptions(count: number): PickerOption[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `folder-${index}`,
    label: `Folder ${index}`,
    icon: "folder",
    keywords: `path/folder-${index}`,
  }));
}

describe("FilterablePicker", () => {
  afterEach(() => {
    cleanup();
  });

  it("hides search input below filterThreshold and renders bounded scrollable list", () => {
    render(
      <FilterablePicker
        options={makeOptions(4)}
        onSelect={vi.fn()}
        listLabel="Destination folders"
      />,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    const list = screen.getByRole("listbox", { name: "Destination folders" });
    expect(list.className).toContain("max-h-64");
    expect(list.className).toContain("overflow-y-auto");
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(4);
    expect(options[0]?.getAttribute("tabindex")).toBe("-1");
  });

  it("supports keyboard navigation, Space selection, and ArrowLeft passthrough without search", () => {
    const onSelect = vi.fn();
    const onParentKeyDown = vi.fn();
    document.addEventListener("keydown", onParentKeyDown);
    try {
      render(<FilterablePicker options={makeOptions(3)} onSelect={onSelect} />);
      const list = screen.getByRole("listbox");
      fireEvent.keyDown(list, { key: "ArrowUp" });
      fireEvent.keyDown(list, { key: " " });
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect.mock.calls[0]?.[0].id).toBe("folder-2");
      expect(onParentKeyDown).not.toHaveBeenCalled();

      fireEvent.keyDown(list, { key: "ArrowLeft" });
      expect(onParentKeyDown).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("keydown", onParentKeyDown);
    }
  });

  it("shows search input above filterThreshold, filters options, and shows empty state", () => {
    render(
      <FilterablePicker
        options={makeOptions(12)}
        onSelect={vi.fn()}
        searchPlaceholder="Filter folders…"
        emptyMessage="No folders match"
      />,
    );
    const input = screen.getByRole("textbox", { name: "Filter folders…" });
    fireEvent.change(input, { target: { value: "Folder 11" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: "Folder 11" })).toBeTruthy();

    fireEvent.change(input, { target: { value: "nonexistent" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("No folders match")).toBeTruthy();
  });

  it("supports keyboard navigation and Enter selection", () => {
    const onSelect = vi.fn();
    render(<FilterablePicker options={makeOptions(10)} onSelect={onSelect} />);
    const input = screen.getByRole("textbox");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0].id).toBe("folder-2");
  });

  it("clears query on first Escape and calls onEscape when query is empty", () => {
    const onEscape = vi.fn();
    render(
      <FilterablePicker
        options={makeOptions(10)}
        onSelect={vi.fn()}
        onEscape={onEscape}
      />,
    );
    const input = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Folder 3" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
    expect(onEscape).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});
