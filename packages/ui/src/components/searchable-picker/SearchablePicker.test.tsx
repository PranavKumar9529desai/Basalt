import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { SearchablePicker } from "./SearchablePicker";
import type { SearchablePickerOption } from "./types";

function makeOptions(count: number): SearchablePickerOption[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `item-${index}`,
    label: `Item ${index}`,
    icon: "folder",
    keywords: `keyword-${index}`,
  }));
}

describe("SearchablePicker", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders search input by default, filters options, and navigates with Arrow/Enter/Escape", () => {
    const onSelect = vi.fn();
    const onEscape = vi.fn();
    render(
      <SearchablePicker
        options={makeOptions(5)}
        onSelect={onSelect}
        onEscape={onEscape}
        listLabel="Items"
      />,
    );

    const input = screen.getByRole("textbox", { name: "Search" }) as HTMLInputElement;
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0].id).toBe("item-2");

    fireEvent.change(input, { target: { value: "Item 4" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);

    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
    expect(onEscape).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("search field is flush borderless across the panel with no focus ring", () => {
    render(
      <SearchablePicker options={makeOptions(3)} listLabel="Items" onEscape={vi.fn()} />,
    );

    const input = screen.getByRole("textbox", { name: "Search" }) as HTMLInputElement;
    const group = input.closest('[data-slot="input-group"]');
    expect(group?.className).not.toContain("border-[var(--sat-layout-border)]");
    expect(group?.className).not.toContain("border-transparent");
    expect(group?.className).not.toContain("bg-[var(--sat-surface-1)]");
    expect(group?.className).not.toContain("has-[[data-slot=input]:focus-visible]:ring");
    expect(group?.className).not.toContain("sat-control-focus-ring");
    expect(input.className).not.toContain("border-input");
    expect(input.className).not.toContain("focus-visible:");
    expect(input.className).not.toContain("focus:ring");
    const wrapper = group?.parentElement;
    expect(wrapper?.className).toContain("w-full");
    expect(wrapper?.className).not.toContain("px-0.5");
    expect(wrapper?.parentElement?.className).toContain("sat-sash-border-bottom");
  });

  it("shared Input and Textarea paint no focus ring or focus border", () => {
    render(
      <>
        <Input aria-label="Title" />
        <Textarea aria-label="Body" />
      </>,
    );

    for (const field of [screen.getByLabelText("Title"), screen.getByLabelText("Body")]) {
      expect(field.className).not.toContain("focus-visible:");
      expect(field.className).not.toContain("focus:ring");
      expect(field.className).toContain("aria-invalid:ring-3");
    }
  });

  it("supports stay-open multi-select checkboxes without calling onClose", () => {
    const onToggle = vi.fn();
    const onClose = vi.fn();
    render(
      <SearchablePicker
        options={makeOptions(3)}
        mode="multi"
        selectedIds={["item-1"]}
        onToggle={onToggle}
        onClose={onClose}
      />,
    );

    const options = screen.getAllByRole("option");
    expect(options[0]?.getAttribute("aria-checked")).toBe("false");
    expect(options[1]?.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(options[0]!);
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ id: "item-0" }), true);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(options[1]!);
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ id: "item-1" }), false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("supports Find or create… empty-state and create-on-miss row", () => {
    const onCreate = vi.fn();
    render(
      <SearchablePicker
        options={makeOptions(3)}
        onSelect={vi.fn()}
        onCreate={onCreate}
      />,
    );

    const input = screen.getByRole("textbox", { name: "Find or create" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "New Property" } });

    const createBtn = screen.getByRole("option", { name: 'Create "New Property"' });
    expect(createBtn).toBeTruthy();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith("New Property");
    expect(input.value).toBe("");
  });

  it("renders active-items section and supports keyboard + pointer drag-reorder", () => {
    const onReorderActive = vi.fn();
    const activeItems: SearchablePickerOption[] = [
      { id: "a", label: "Title" },
      { id: "b", label: "Status" },
      { id: "c", label: "Priority" },
    ];
    render(
      <SearchablePicker
        activeItems={activeItems}
        activeLabel="Visible"
        inactiveLabel="Hidden"
        options={[{ id: "d", label: "Notes" }]}
        mode="multi"
        selectedIds={["a", "b", "c"]}
        onReorderActive={onReorderActive}
      />,
    );

    expect(screen.getByText("Visible")).toBeTruthy();
    expect(screen.getByText("Hidden")).toBeTruthy();

    const input = screen.getByRole("textbox");
    // Highlight first active item (index 0) and move it down with Alt+ArrowDown
    fireEvent.keyDown(input, { key: "ArrowDown", altKey: true });
    expect(onReorderActive).toHaveBeenCalledWith(["b", "a", "c"]);

    // Pointer drag-reorder on handle
    onReorderActive.mockClear();
    const handles = screen.getAllByRole("button", { name: /Reorder / });
    expect(handles).toHaveLength(3);
    const list = screen.getByRole("listbox");
    const rows = Array.from(list.querySelectorAll("[data-picker-active-index]"));
    rows.forEach((row, idx) => {
      vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
        top: idx * 28,
        bottom: (idx + 1) * 28,
        left: 0,
        right: 200,
        width: 200,
        height: 28,
        x: 0,
        y: idx * 28,
        toJSON: () => ({}),
      });
    });

    fireEvent.pointerDown(handles[0]!, { clientY: 14 });
    // Past the last row's midpoint + hysteresis margin (70 + 6).
    fireEvent.pointerMove(document, { clientY: 84 });
    fireEvent.pointerUp(document, { clientY: 84 });
    expect(onReorderActive).toHaveBeenCalledWith(["b", "c", "a"]);
  });

  it("supports > drill-down and < Back sub-view stack", () => {
    const onEscape = vi.fn();
    const onSubSelect = vi.fn();
    render(
      <SearchablePicker
        onEscape={onEscape}
        options={[
          {
            id: "view-cards",
            label: "Cards",
            hasSubView: true,
            subView: {
              id: "cards-config",
              title: "Configure Cards",
              picker: {
                options: [
                  { id: "size-sm", label: "Small" },
                  { id: "size-lg", label: "Large" },
                ],
                onSelect: onSubSelect,
              },
            },
          },
          { id: "view-table", label: "Table" },
        ]}
      />,
    );

    const drillBtn = screen.getByRole("button", { name: "Configure Cards" });
    fireEvent.click(drillBtn);

    expect(screen.getByRole("button", { name: "Back to Options" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Small" })).toBeTruthy();

    fireEvent.click(screen.getByRole("option", { name: "Small" }));
    expect(onSubSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "size-sm" }));

    // Escape pops sub-view instead of closing parent
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(onEscape).not.toHaveBeenCalled();
    expect(screen.getByRole("option", { name: "Table" })).toBeTruthy();
  });

  it("renders pinned footer actions outside the scrollable list", () => {
    const onAddView = vi.fn();
    render(
      <SearchablePicker
        options={makeOptions(3)}
        footerActions={[
          { id: "add-view", label: "Add view", icon: "plus", onSelect: onAddView },
        ]}
      />,
    );

    const footerBtn = screen.getByRole("button", { name: "Add view" });
    expect(footerBtn.closest("[role='listbox']")).toBeNull();
    fireEvent.click(footerBtn);
    expect(onAddView).toHaveBeenCalledTimes(1);
  });

  it("renders beforeList content and option trailing content alongside the named search field", () => {
    render(
      <SearchablePicker
        options={[{ id: "alpha", label: "Alpha", trailing: <span>12</span> }]}
        beforeList={<div>Before list</div>}
      />,
    );

    expect(screen.getByText("Before list")).toBeTruthy();
    expect(screen.getByRole("option", { name: /Alpha/ }).textContent).toContain("12");
    expect(screen.getByRole("textbox", { name: "Search" })).toBeTruthy();
  });

  it("hides search below filterThreshold and filters with an empty state above it", () => {
    const { unmount } = render(
      <SearchablePicker
        options={makeOptions(4)}
        onSelect={vi.fn()}
        filterThreshold={8}
        listLabel="Destination folders"
      />,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getAllByRole("option")).toHaveLength(4);
    unmount();

    render(
      <SearchablePicker
        options={makeOptions(12)}
        onSelect={vi.fn()}
        filterThreshold={8}
        searchPlaceholder="Filter folders…"
        emptyMessage="No folders match"
      />,
    );
    const input = screen.getByRole("textbox", { name: "Filter folders" });
    fireEvent.change(input, { target: { value: "Item 11" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: "Item 11" })).toBeTruthy();

    fireEvent.change(input, { target: { value: "nonexistent" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("No folders match")).toBeTruthy();
  });
});
