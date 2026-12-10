import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxItemText,
  ComboboxList,
  ComboboxValue,
} from "./combobox";
import { Icon } from "../icons";

const FRUITS = [
  { value: "apple", label: "Apple" },
  { value: "banana", label: "Banana" },
  { value: "cherry", label: "Cherry" },
];

const fruitLabel = (value: string) =>
  FRUITS.find((fruit) => fruit.value === value)?.label ?? value;

interface FruitComboboxProps {
  multiple?: boolean;
  initialValue?: string | string[] | null;
  allowCustomValue?: boolean;
  onValueChange?: (next: string | string[] | null) => void;
}

function FruitCombobox({ multiple = false, initialValue = null, allowCustomValue = false, onValueChange }: FruitComboboxProps) {
  const [value, setValue] = useState<string | string[] | null>(initialValue);
  const handleChange = (next: string | string[] | null) => {
    setValue(next);
    onValueChange?.(next);
  };
  if (multiple) {
    return (
      <Combobox multiple value={(value as string[] | null) ?? []} onValueChange={handleChange} itemToLabel={fruitLabel}>
        <ComboboxChips>
          <ComboboxValue>
            {(state) =>
              ((state.value as string[]) ?? []).map((entry, index) => (
                <ComboboxChip key={entry} value={entry}>
                  {state.labels[index] ?? entry}
                  <ComboboxChipRemove aria-label={"Remove " + (state.labels[index] ?? entry)}>
                    <Icon name="x" size={10} />
                  </ComboboxChipRemove>
                </ComboboxChip>
              ))}
          </ComboboxValue>
          <ComboboxInput aria-label="Fruit tags" placeholder="Add fruit…" />
        </ComboboxChips>
        <ComboboxContent>
          <ComboboxEmpty>No fruit found.</ComboboxEmpty>
          <ComboboxList>
            {FRUITS.map((fruit) => (
              <ComboboxItem key={fruit.value} value={fruit.value} label={fruit.label}>
                <ComboboxItemText>{fruit.label}</ComboboxItemText>
                <ComboboxItemIndicator>
                  <Icon name="check" size={12} />
                </ComboboxItemIndicator>
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    );
  }
  return (
    <Combobox allowCustomValue={allowCustomValue} value={value as string | null} onValueChange={handleChange} itemToLabel={fruitLabel}>
      <ComboboxInput aria-label="Fruit" placeholder="Pick a fruit" />
      <ComboboxContent>
        <ComboboxEmpty>No fruit found.</ComboboxEmpty>
        <ComboboxList>
          {FRUITS.map((fruit) => (
            <ComboboxItem key={fruit.value} value={fruit.value} label={fruit.label}>
              <ComboboxItemText>{fruit.label}</ComboboxItemText>
              <ComboboxItemIndicator>
                <Icon name="check" size={12} />
              </ComboboxItemIndicator>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

describe("Combobox", () => {
  it("multiple: picking an option adds a chip and reports the array", async () => {
    const onValueChange = vi.fn();
    render(<FruitCombobox multiple initialValue={["apple"]} onValueChange={onValueChange} />);
    expect(screen.getByText("Apple")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Fruit tags"), { target: { value: "ban" } });
    const banana = await screen.findByRole("option", { name: "Banana" });
    fireEvent.click(banana);
    await waitFor(() => {
      expect(onValueChange).toHaveBeenCalledWith(["apple", "banana"]);
    });
  });

  it("multiple: chip remove reports the array without the value", async () => {
    const onValueChange = vi.fn();
    render(<FruitCombobox multiple initialValue={["apple", "banana"]} onValueChange={onValueChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Apple" }));
    await waitFor(() => {
      expect(onValueChange).toHaveBeenCalledWith(["banana"]);
    });
  });

  it("single with custom value: Enter on unmatched text reports the text", async () => {
    const onValueChange = vi.fn();
    render(<FruitCombobox allowCustomValue onValueChange={onValueChange} />);
    const input = screen.getByLabelText("Fruit");
    fireEvent.change(input, { target: { value: "kiwi" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(onValueChange).toHaveBeenCalledWith("kiwi");
    });
  });
});
