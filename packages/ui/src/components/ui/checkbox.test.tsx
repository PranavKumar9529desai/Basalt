import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Checkbox, createCheckboxController } from "./checkbox";

Element.prototype.getAnimations = () => [];

function ControlledCheckbox() {
  const [checked, setChecked] = useState(false);
  return (
    <>
      <Checkbox.Root
        aria-label="Terms"
        checked={checked}
        onCheckedChange={(next) => setChecked(next === true)}
      >
        <Checkbox.Indicator />
      </Checkbox.Root>
      <output>{checked ? "on" : "off"}</output>
    </>
  );
}

describe("Checkbox", () => {
  it("toggles when Space activates it", () => {
    const onCheckedChange = vi.fn((checked: boolean | "indeterminate") => {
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
    expect(onCheckedChange.mock.calls[0]?.[0]).toBe(true);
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
    const onCheckedChange = vi.fn((checked: boolean | "indeterminate") => {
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
    expect(onCheckedChange.mock.calls[0]?.[0]).toBe(true);
    expect(checkbox.getAttribute("aria-checked")).toBe("mixed");
  });
  it("forwards press details and honours cancel()", () => {
    const onCheckedChange = vi.fn(
      (
        _checked: boolean | "indeterminate",
        details: { reason: string; cancel: unknown },
      ) => {
        void details;
      },
    );
    render(
      <Checkbox.Root
        aria-label="Details checkbox"
        defaultChecked={false}
        onCheckedChange={onCheckedChange}
      >
        <Checkbox.Indicator />
      </Checkbox.Root>,
    );
    const checkbox = screen.getByRole("checkbox", {
      name: "Details checkbox",
    });
    fireEvent.click(checkbox);
    const details = onCheckedChange.mock.calls[0]?.[1] as {
      reason: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("press");
    expect(typeof details.cancel).toBe("function");
  });

  it("keeps the checkbox unchecked when details.cancel() is called", () => {
    render(
      <Checkbox.Root
        aria-label="Cancellable checkbox"
        defaultChecked={false}
        onCheckedChange={(_checked, details) => details.cancel()}
      >
        <Checkbox.Indicator />
      </Checkbox.Root>,
    );
    const checkbox = screen.getByRole("checkbox", {
      name: "Cancellable checkbox",
    });
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
  });

  it("drives the checkbox through a vendor controller", () => {
    const controller = createCheckboxController();
    render(
      <Checkbox.Root
        aria-label="Controlled checkbox"
        defaultChecked={false}
        controller={controller}
      >
        <Checkbox.Indicator />
      </Checkbox.Root>,
    );
    const checkbox = screen.getByRole("checkbox", {
      name: "Controlled checkbox",
    });
    expect(controller.getChecked()).toBe(false);
    let setResult = false;
    act(() => {
      setResult = controller.setChecked(true);
    });
    expect(setResult).toBe(true);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    let toggleResult = false;
    act(() => {
      toggleResult = controller.toggle();
    });
    expect(toggleResult).toBe(true);
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    controller.focus();
    expect(document.activeElement).toBe(checkbox);
  });

  it("renders the standard indicator when no children are given", () => {
    const { container } = render(
      <Checkbox.Root aria-label="Convenience checkbox" defaultChecked />,
    );
    expect(
      container.querySelector('[data-slot="checkbox-indicator"]'),
    ).toBeTruthy();
  });

  it("forwards indeterminate from the controller instead of collapsing it", () => {
    const controller = createCheckboxController();
    const onCheckedChange = vi.fn();
    render(
      <Checkbox.Root
        aria-label="Tri-state checkbox"
        controller={controller}
        onCheckedChange={onCheckedChange}
      />,
    );
    act(() => {
      controller.setChecked("indeterminate");
    });
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    expect(onCheckedChange.mock.calls[0]?.[0]).toBe("indeterminate");
  });

  it("renders a caller element for the root via render", () => {
    render(
      <Checkbox.Root
        aria-label="Rendered checkbox"
        defaultChecked
        render={
          <button
            type="button"
            aria-label="Rendered checkbox"
            data-testid="checkbox-root"
          />
        }
      >
        <Checkbox.Indicator />
      </Checkbox.Root>,
    );
    const root = screen.getByTestId("checkbox-root");
    expect(root.getAttribute("role")).toBe("checkbox");
    expect(root.getAttribute("aria-checked")).toBe("true");
  });
});
