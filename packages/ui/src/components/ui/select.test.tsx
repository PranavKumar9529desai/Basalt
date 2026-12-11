import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SelectInput, SelectList } from "@ui-sdk/react/select";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  Select,
  SelectClear,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  createSelectController,
} from "./select";

const FRUITS = [
  { value: "apple", label: "Apple" },
  { value: "banana", label: "Banana" },
  { value: "cherry", label: "Cherry" },
  { value: "date", label: "Date" },
];

interface FruitSelectProps {
  initialValue?: string | null;
  withItems?: boolean;
  disabledValues?: readonly string[];
  onValueChange?: (value: string) => void;
  onHighlight?: (value: string | null) => void;
}

function FruitSelect({
  initialValue = null,
  withItems = true,
  disabledValues = [],
  onValueChange,
  onHighlight,
}: FruitSelectProps) {
  const [value, setValue] = useState<string | null>(initialValue);
  return (
    <Select
      value={value}
      placeholder="Pick a fruit"
      items={withItems ? FRUITS : undefined}
      onValueChange={(next) => {
        setValue(next);
        if (next !== null) onValueChange?.(next);
      }}
      onHighlight={onHighlight}
    >
      <SelectTrigger aria-label="Fruit">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {FRUITS.map((fruit) => (
          <SelectItem
            key={fruit.value}
            value={fruit.value}
            disabled={disabledValues.includes(fruit.value)}
          >
            <SelectItemText>{fruit.label}</SelectItemText>
            <SelectItemIndicator>
              <span aria-hidden="true">✓</span>
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function trigger(): HTMLElement {
  return screen.getByRole("combobox", { name: "Fruit" });
}

function option(name: string): HTMLElement {
  return screen.getByRole("option", { name, hidden: true });
}

// fireEvent does not synthesize the click a real Enter dispatches on a
// button, so the activation click is fired explicitly after the keydown.
async function openWithEnter(): Promise<HTMLElement> {
  fireEvent.keyDown(trigger(), { key: "Enter" });
  fireEvent.click(trigger());
  return screen.findByRole("option", { name: "Apple", hidden: true });
}

describe("Select", () => {
  it("shows the controlled value's label before the list opens when items are passed", () => {
    render(<FruitSelect initialValue="cherry" />);
    expect(trigger().textContent).toContain("Cherry");
  });

  it("shows the placeholder while the value is null", () => {
    render(<FruitSelect initialValue={null} />);
    expect(trigger().textContent).toContain("Pick a fruit");
  });

  it("opens on pointer click", async () => {
    render(<FruitSelect initialValue="apple" />);
    fireEvent.click(trigger());
    expect(await screen.findByRole("option", { name: "Banana" })).toBeTruthy();
  });

  it("opens with ArrowDown on the trigger", async () => {
    render(<FruitSelect initialValue="apple" />);
    fireEvent.keyDown(trigger(), { key: "ArrowDown" });
    expect(await screen.findByRole("option", { name: "Banana" })).toBeTruthy();
  });

  it("moves the highlight with arrows, skipping disabled items, and reports it via onHighlight", async () => {
    const onHighlight = vi.fn();
    render(
      <FruitSelect
        initialValue="apple"
        disabledValues={["banana"]}
        onHighlight={onHighlight}
      />,
    );
    const first = await openWithEnter();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    await waitFor(() => {
      expect(document.activeElement).toBe(option("Cherry"));
    });
    expect(onHighlight).toHaveBeenCalledWith(
      "cherry",
      expect.objectContaining({ index: 2 }),
    );
  });

  it("typeahead jumps the highlight to the matching item", async () => {
    const onHighlight = vi.fn();
    render(<FruitSelect initialValue="apple" onHighlight={onHighlight} />);
    const first = await openWithEnter();
    fireEvent.keyDown(first, { key: "c" });
    fireEvent.keyDown(option("Cherry"), { key: "h" });
    await waitFor(() => {
      expect(onHighlight).toHaveBeenLastCalledWith(
        "cherry",
        expect.objectContaining({ index: expect.any(Number) }),
      );
    });
  });

  it("Enter selects the highlighted item, closes, and returns focus to the trigger", async () => {
    const onValueChange = vi.fn();
    render(<FruitSelect initialValue="apple" onValueChange={onValueChange} />);
    const first = await openWithEnter();
    const banana = option("Banana");
    fireEvent.keyDown(first, { key: "ArrowDown" });
    await waitFor(() => {
      expect(document.activeElement).toBe(banana);
    });
    fireEvent.keyDown(banana, { key: "Enter" });
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith("banana");
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(document.activeElement).toBe(trigger());
    expect(trigger().textContent).toContain("Banana");
  });

  it("Escape closes without changing the value", async () => {
    const onValueChange = vi.fn();
    render(<FruitSelect initialValue="apple" onValueChange={onValueChange} />);
    const first = await openWithEnter();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    await waitFor(() => {
      expect(document.activeElement).toBe(option("Banana"));
    });
    fireEvent.keyDown(option("Banana"), { key: "Escape" });
    expect(onValueChange).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).toBeNull();
    });
    expect(trigger().textContent).toContain("Apple");
  });

  it("does not choose a disabled item on pointer press", async () => {
    const onValueChange = vi.fn();
    render(
      <FruitSelect
        initialValue="apple"
        disabledValues={["banana"]}
        onValueChange={onValueChange}
      />,
    );
    fireEvent.click(trigger());
    const banana = await screen.findByRole("option", { name: "Banana" });
    fireEvent.click(banana);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole("listbox")).toBeTruthy();
  });
  it("forwards value-change details to a direct onValueChange handler", async () => {
    const onValueChange = vi.fn();
    function DirectSelect() {
      const [value, setValue] = useState<string | null>("apple");
      return (
        <Select
          value={value}
          items={FRUITS}
          onValueChange={(next, details) => {
            onValueChange(next, details);
            setValue(next);
          }}
        >
          <SelectTrigger aria-label="Fruit">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FRUITS.map((fruit) => (
              <SelectItem key={fruit.value} value={fruit.value}>
                <SelectItemText>{fruit.label}</SelectItemText>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    render(<DirectSelect />);
    fireEvent.click(trigger());
    fireEvent.click(await screen.findByRole("option", { name: "Banana" }));
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toBe("banana");
    const details = onValueChange.mock.calls[0]?.[1] as {
      reason: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("item-press");
    expect(typeof details.cancel).toBe("function");
  });

  it("opens through a vendor controller", async () => {
    const controller = createSelectController();
    render(
      <Select
        defaultValue="apple"
        items={FRUITS}
        controller={controller}
      >
        <SelectTrigger aria-label="Fruit">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FRUITS.map((fruit) => (
            <SelectItem key={fruit.value} value={fruit.value}>
              <SelectItemText>{fruit.label}</SelectItemText>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>,
    );
    expect(controller.isOpen()).toBe(false);
    let opened = false;
    act(() => {
      opened = controller.setOpen(true);
    });
    expect(opened).toBe(true);
    expect(controller.isOpen()).toBe(true);
    expect(await screen.findByRole("option", { name: "Banana" })).toBeTruthy();
    act(() => {
      controller.setOpen(false);
    });
    expect(controller.isOpen()).toBe(false);
  });

  it("renders the chevron by default and lets a caller turn it off", () => {
    const { rerender } = render(
      <Select items={FRUITS}>
        <SelectTrigger aria-label="Fruit">
          <SelectValue />
        </SelectTrigger>
      </Select>,
    );
    expect(
      screen.getByRole("combobox", { name: "Fruit" }).querySelector("svg"),
    ).toBeTruthy();
    rerender(
      <Select items={FRUITS}>
        <SelectTrigger aria-label="Fruit" chevron={false}>
          <SelectValue />
        </SelectTrigger>
      </Select>,
    );
    expect(
      screen.getByRole("combobox", { name: "Fruit" }).querySelector("svg"),
    ).toBeNull();
  });

  it("applies the sm trigger size", () => {
    render(
      <Select items={FRUITS}>
        <SelectTrigger aria-label="Fruit" size="sm">
          <SelectValue />
        </SelectTrigger>
      </Select>,
    );
    const trigger = screen.getByRole("combobox", { name: "Fruit" });
    expect(trigger.className).toContain("h-7");
    expect(trigger.className).toContain("sat-type-compact");
  });

  it("forwards item keywords to filtering and disabled to the option", async () => {
    render(
      <Select
        items={[
          { value: "apple", label: "Apple", keywords: ["red"] },
          { value: "banana", label: "Banana", keywords: ["yellow"] },
        ]}
      >
        <SelectTrigger aria-label="Fruit">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectInput aria-label="Search fruit" />
          <SelectList>
            <SelectItem value="apple">Apple</SelectItem>
            <SelectItem value="banana" disabled>
              Banana
            </SelectItem>
          </SelectList>
        </SelectContent>
      </Select>,
    );
    fireEvent.click(trigger());
    fireEvent.change(screen.getByRole("combobox", { name: "Search fruit" }), {
      target: { value: "yellow" },
    });
    await waitFor(() => {
      expect(screen.queryByRole("option", { name: "Apple" })).toBeNull();
    });
    expect(option("Banana").getAttribute("aria-disabled")).toBe("true");
  });

  it("reports null to onValueChange when the clear button is pressed", async () => {
    const onValueChange = vi.fn();
    render(
      <Select
        defaultValue="apple"
        placeholder="Pick a fruit"
        items={FRUITS}
        onValueChange={onValueChange}
      >
        <div>
          <SelectTrigger aria-label="Fruit">
            <SelectValue />
          </SelectTrigger>
          <SelectClear aria-label="Clear fruit" />
        </div>
        <SelectContent>
          {FRUITS.map((fruit) => (
            <SelectItem key={fruit.value} value={fruit.value}>
              <SelectItemText>{fruit.label}</SelectItemText>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear fruit" }));
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toBeNull();
    expect(trigger().textContent).toContain("Pick a fruit");
  });

  it("renders the group, label and separator parts", async () => {
    const { container } = render(
      <Select items={FRUITS}>
        <SelectTrigger aria-label="Fruit">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectLabel>Fruits</SelectLabel>
          <SelectGroup>
            <SelectGroupLabel>Citrus</SelectGroupLabel>
            <SelectItem value="apple">Apple</SelectItem>
          </SelectGroup>
          <SelectSeparator />
        </SelectContent>
      </Select>,
    );
    fireEvent.click(trigger());
    await screen.findByRole("option", { name: "Apple" });
    for (const slot of [
      "select-label",
      "select-group",
      "select-group-label",
      "select-separator",
    ]) {
      expect(container.querySelector('[data-slot="' + slot + '"]')).toBeTruthy();
    }
  });
});
