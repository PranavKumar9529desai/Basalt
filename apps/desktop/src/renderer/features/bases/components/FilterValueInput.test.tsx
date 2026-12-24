import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/ui/popover";
import { FilterValueInput } from "./FilterValueInput";
import type { FilterValueSuggestion } from "../lib/filterSuggestions";

const suggestionsMock = vi.fn(async () => [] as FilterValueSuggestion[]);

vi.mock("@workspace/views/react", () => ({
  useViewServices: () => ({ listFolders: () => [] }),
}));

vi.mock("../lib/filterSuggestions", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/filterSuggestions")>();
  return {
    ...original,
    getFilterValueSuggestions: () => suggestionsMock(),
  };
});

let roots: Root[] = [];
let containers: HTMLElement[] = [];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function renderUi(ui: ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  containers.push(container);
  await act(async () => {
    root.render(ui);
  });
}

afterEach(async () => {
  await act(async () => {
    for (const root of roots) root.unmount();
  });
  for (const container of containers) container.remove();
  roots = [];
  containers = [];
});

beforeEach(() => {
  suggestionsMock.mockReset();
  suggestionsMock.mockResolvedValue([]);
});

async function renderInput(props: Partial<ComponentProps<typeof FilterValueInput>> = {}) {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  await renderUi(
    <FilterValueInput
      property="file.folder"
      operator="inFolder"
      value=""
      result={null}
      onChange={onChange}
      onCommit={onCommit}
      {...props}
    />,
  );
  return { onChange, onCommit };
}

describe("FilterValueInput", () => {
  it("renders suggestions with icons, and picking one commits its value", async () => {
    suggestionsMock.mockResolvedValue([{ value: "area", label: "Area", icon: "folder" }]);
    const { onCommit } = await renderInput();

    const input = screen.getByRole("combobox", { name: "Filter value" });
    fireEvent.change(input, { target: { value: "are" } });

    const option = await screen.findByRole("option", { name: "Area" });
    expect(option.querySelector("svg")).toBeTruthy();

    fireEvent.click(option);

    await waitFor(() => {
      expect(onCommit).toHaveBeenCalledWith("area");
    });
  });

  it("commits free text on Enter when no suggestion is highlighted", async () => {
    const { onCommit } = await renderInput({ value: "custom-value" });

    const input = screen.getByRole("combobox", { name: "Filter value" });
    input.focus();
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(onCommit).toHaveBeenCalledWith("custom-value");
    });
  });

  it("Escape closes only the suggestion list, not a host popover", async () => {
    suggestionsMock.mockResolvedValue([{ value: "area", label: "Area", icon: "folder" }]);

    await renderUi(
      <Popover defaultOpen>
        <PopoverTrigger>Open filter</PopoverTrigger>
        <PopoverContent>
          <div>Host body</div>
          <FilterValueInput
            property="file.folder"
            operator="inFolder"
            value="are"
            result={null}
            onChange={() => {}}
            onCommit={() => {}}
          />
        </PopoverContent>
      </Popover>,
    );

    const input = screen.getByRole("combobox", { name: "Filter value" });
    fireEvent.change(input, { target: { value: "area" } });
    await screen.findByRole("option", { name: "Area" });

    fireEvent.keyDown(input, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("option", { name: "Area" })).toBeNull();
    });
    expect(screen.getByText("Host body")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Filter value" })).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("combobox", { name: "Filter value" }), { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByText("Host body")).toBeNull();
    });
  });
});
