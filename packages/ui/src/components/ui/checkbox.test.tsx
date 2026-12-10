import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Checkbox } from "./checkbox";

Element.prototype.getAnimations = () => [];

function ControlledCheckbox() {
  const [checked, setChecked] = useState(false);
  return (
    <>
      <Checkbox.Root
        aria-label="Terms"
        checked={checked}
        onCheckedChange={(next: boolean) => setChecked(next)}
      >
        <Checkbox.Indicator />
      </Checkbox.Root>
      <output>{checked ? "on" : "off"}</output>
    </>
  );
}

describe("Checkbox", () => {
  it("toggles when Space activates it", () => {
    const onCheckedChange = vi.fn((checked: boolean) => {
      void checked;
    });
    render(
      <Checkbox.Root
        aria-label="Accept"
        defaultChecked={false}
        onCheckedChange={onCheckedChange}
      >
        <Checkbox.Indicator />
      </Checkbox.Root>,
    );
    const checkbox = screen.getByRole("checkbox", { name: "Accept" });
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    checkbox.focus();
    // jsdom leaves the button activation click from Space to the test.
    fireEvent.keyDown(checkbox, { key: " ", code: "Space" });
    fireEvent.keyUp(checkbox, { key: " ", code: "Space" });
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it("follows the controlled value on click", () => {
    render(<ControlledCheckbox />);
    const checkbox = screen.getByRole("checkbox", { name: "Terms" });
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("off")).toBeTruthy();
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("on")).toBeTruthy();
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("off")).toBeTruthy();
  });

  it("renders indeterminate as mixed and a press reports checked", () => {
    const onCheckedChange = vi.fn((checked: boolean) => {
      void checked;
    });
    render(
      <Checkbox.Root
        aria-label="Select all"
        checked="indeterminate"
        onCheckedChange={onCheckedChange}
      >
        <Checkbox.Indicator />
      </Checkbox.Root>,
    );
    const checkbox = screen.getByRole("checkbox", { name: "Select all" });
    expect(checkbox.getAttribute("aria-checked")).toBe("mixed");
    fireEvent.click(checkbox);
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(checkbox.getAttribute("aria-checked")).toBe("mixed");
  });
});
