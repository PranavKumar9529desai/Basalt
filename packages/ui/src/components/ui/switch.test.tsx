import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Switch, createSwitchController } from "./switch";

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
    expect(onCheckedChange.mock.calls[0]?.[0]).toBe(true);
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
  it("forwards press details verbatim as the second argument", () => {
    const onCheckedChange = vi.fn();
    render(
      <Switch.Root
        aria-label="Details switch"
        defaultChecked={false}
        onCheckedChange={onCheckedChange}
      >
        <Switch.Thumb />
      </Switch.Root>,
    );
    fireEvent.click(screen.getByRole("switch", { name: "Details switch" }));
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    const details = onCheckedChange.mock.calls[0]?.[1] as {
      reason: string;
      source: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("press");
    expect(typeof details.source).toBe("string");
    expect(typeof details.cancel).toBe("function");
  });

  it("keeps the switch off when details.cancel() is called", () => {
    render(
      <Switch.Root
        aria-label="Cancellable switch"
        defaultChecked={false}
        onCheckedChange={(_checked, details) => details.cancel()}
      >
        <Switch.Thumb />
      </Switch.Root>,
    );
    const toggle = screen.getByRole("switch", {
      name: "Cancellable switch",
    });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("drives the switch through a vendor controller", () => {
    const controller = createSwitchController();
    const onCheckedChange = vi.fn();
    render(
      <Switch.Root
        aria-label="Controlled switch"
        defaultChecked={false}
        controller={controller}
        onCheckedChange={onCheckedChange}
      >
        <Switch.Thumb />
      </Switch.Root>,
    );
    const toggle = screen.getByRole("switch", { name: "Controlled switch" });
    expect(controller.getChecked()).toBe(false);
    let setResult = false;
    act(() => {
      setResult = controller.setChecked(true);
    });
    expect(setResult).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(onCheckedChange.mock.calls[0]?.[0]).toBe(true);
    // The accessible name is state-stable: it does not swap on toggle.
    expect(screen.getByRole("switch", { name: "Controlled switch" })).toBe(
      toggle,
    );
    controller.focus();
    expect(document.activeElement).toBe(toggle);
  });

  it("renders the standard thumb when no children are given", () => {
    const { container } = render(
      <Switch.Root aria-label="Convenience switch" defaultChecked />,
    );
    expect(container.querySelector('[data-slot="switch-thumb"]')).toBeTruthy();
  });

  it("renders a caller element for the root and the thumb via render", () => {
    render(
      <Switch.Root
        aria-label="Rendered switch"
        defaultChecked
        render={
          <button
            type="button"
            aria-label="Rendered switch"
            data-testid="switch-root"
          />
        }
      >
        <Switch.Thumb render={<span data-testid="switch-thumb-custom" />} />
      </Switch.Root>,
    );
    const root = screen.getByTestId("switch-root");
    expect(root.getAttribute("role")).toBe("switch");
    expect(root.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("switch-thumb-custom")).toBeTruthy();
  });
});
