import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteItemIcon,
  AutocompleteItemText,
  AutocompleteList,
} from "./autocomplete";

const FRUITS = [
  { value: "apple", label: "Apple" },
  { value: "banana", label: "Banana" },
  { value: "cherry", label: "Cherry" },
];

function FruitAutocomplete({ filter }: { filter?: false | "contains" }) {
  const [value, setValue] = useState("");
  return (
    <Autocomplete value={value} onValueChange={setValue} items={FRUITS} filter={filter}>
      <AutocompleteInput aria-label="Fruit" />
      <AutocompleteContent>
        <AutocompleteEmpty>No matching values</AutocompleteEmpty>
        <AutocompleteList />
      </AutocompleteContent>
    </Autocomplete>
  );
}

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

describe("Autocomplete", () => {
  it("filters items, moves with arrows, fills on Enter, and keeps focus in the input", async () => {
    await renderUi(<FruitAutocomplete />);
    const input = screen.getByRole("combobox", { name: "Fruit" });

    fireEvent.change(input, { target: { value: "ban" } });
    const banana = await screen.findByRole("option", { name: "Banana" });
    expect(screen.queryByRole("option", { name: "Apple" })).toBeNull();

    input.focus();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect((input as HTMLInputElement).value).toBe("Banana");
    });
    expect(screen.queryByRole("option", { name: "Banana" })).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(banana).toBeTruthy();
  });

  it("passes filter={false} through without hiding server-filtered items", async () => {
    await renderUi(<FruitAutocomplete filter={false} />);
    const input = screen.getByRole("combobox", { name: "Fruit" });

    fireEvent.change(input, { target: { value: "zz" } });

    expect(await screen.findByRole("option", { name: "Apple" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Banana" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Cherry" })).toBeTruthy();
  });

  it("renders manual item icons, matched text, labels, and keywords", async () => {
    await renderUi(
      <Autocomplete items={[{ value: "apple", label: "Apple", keywords: ["pome"] }]}>
        <AutocompleteInput aria-label="Fruit" />
        <AutocompleteContent>
          <AutocompleteList>
            {() => (
              <AutocompleteItem value="apple" label="Apple" keywords={["pome"]}>
                <AutocompleteItemIcon>
                  <svg data-testid="fruit-icon" />
                </AutocompleteItemIcon>
                <AutocompleteItemText>Apple</AutocompleteItemText>
              </AutocompleteItem>
            )}
          </AutocompleteList>
        </AutocompleteContent>
      </Autocomplete>,
    );

    const input = screen.getByRole("combobox", { name: "Fruit" });
    fireEvent.change(input, { target: { value: "pome" } });

    const option = await screen.findByRole("option", { name: "Apple" });
    expect(screen.getByTestId("fruit-icon")).toBeTruthy();
    expect(option.querySelector("[data-slot=autocomplete-item-text]")).toBeTruthy();
  });

  it("submits typed text on Enter when no suggestion is highlighted", async () => {
    const onSubmit = vi.fn();
    await renderUi(
      <Autocomplete onSubmit={onSubmit}>
        <AutocompleteInput aria-label="Fruit" />
        <AutocompleteContent>
          <AutocompleteList />
        </AutocompleteContent>
      </Autocomplete>,
    );

    const input = screen.getByRole("combobox", { name: "Fruit" });
    fireEvent.change(input, { target: { value: "kiwi" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith("kiwi", expect.anything());
    });
  });
});
