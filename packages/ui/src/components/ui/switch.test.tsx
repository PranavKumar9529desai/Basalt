import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Switch } from "./switch";

function ControlledSwitch() {
  const [checked, setChecked] = useState(true);
  return (
    <>
      <Switch.Root
        aria-label="Wi-Fi"
        checked={checked}
        onCheckedChange={(next: boolean) => setChecked(next)}
      >
        <Switch.Thumb />
      </Switch.Root>
      <output>{checked ? "on" : "off"}</output>
    </>
  );
}

describe("Switch", () => {
  it("toggles when Space activates it", () => {
    const onCheckedChange = vi.fn((checked: boolean) => {
      void checked;
    });
    render(
      <Switch.Root
        aria-label="Airplane mode"
        defaultChecked={false}
        onCheckedChange={onCheckedChange}
      >
        <Switch.Thumb />
      </Switch.Root>,
    );
    const toggle = screen.getByRole("switch", { name: "Airplane mode" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    toggle.focus();
    // jsdom leaves the button activation click from Space to the test.
    fireEvent.keyDown(toggle, { key: " ", code: "Space" });
    fireEvent.keyUp(toggle, { key: " ", code: "Space" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it("follows the controlled value on click", () => {
    const { container } = render(<ControlledSwitch />);
    const toggle = screen.getByRole("switch", { name: "Wi-Fi" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("on")).toBeTruthy();
    expect(container.querySelector('[data-slot="switch-thumb"]')).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("off")).toBeTruthy();
  });
});
