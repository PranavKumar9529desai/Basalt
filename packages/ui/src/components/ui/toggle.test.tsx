import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Toggle, ToggleGroup, createToggleController } from "./toggle";

function pressToggle(label: string) {
  return screen.getByRole("button", { name: label });
}

describe("Toggle", () => {
  it("presses on click and unpresses on a second click", () => {
    render(<Toggle aria-label="Star" defaultPressed={false} />);
    const toggle = pressToggle("Star");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.hasAttribute("data-pressed")).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.hasAttribute("data-pressed")).toBe(false);
  });

  it("keeps the accessible name stable while pressed", () => {
    render(<Toggle aria-label="Star" />);
    const toggle = pressToggle("Star");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Star" })).toBe(toggle);
  });

  it("starts pressed with defaultPressed", () => {
    render(<Toggle aria-label="Star" defaultPressed />);
    expect(pressToggle("Star").getAttribute("aria-pressed")).toBe("true");
  });

  it("cancel keeps the current state", () => {
    const onPressedChange = vi.fn((_pressed: boolean, details: { cancel: () => void }) => {
      details.cancel();
    });
    render(
      <Toggle aria-label="Cancellable" defaultPressed={false} onPressedChange={onPressedChange} />,
    );
    const toggle = pressToggle("Cancellable");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(onPressedChange).toHaveBeenCalledTimes(1);
    const details = onPressedChange.mock.calls[0]?.[1] as unknown as { reason: string };
    expect(details.reason).toBe("press");
  });

  it("drives a toggle through a vendor controller", () => {
    const controller = createToggleController();
    render(
      <Toggle aria-label="Star" controller={controller} defaultPressed={false} />,
    );
    const toggle = pressToggle("Star");
    expect(controller.isPressed()).toBe(false);
    act(() => {
      expect(controller.setPressed(true)).toBe(true);
    });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(controller.isPressed()).toBe(true);
  });

  it("keeps a disabled toggle in the tab order with focusableWhenDisabled", () => {
    render(
      <Toggle aria-label="Pin" disabled focusableWhenDisabled defaultPressed={false} />,
    );
    const toggle = pressToggle("Pin");
    expect(toggle.hasAttribute("disabled")).toBe(false);
    expect(toggle.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });

  it("stays pressed when a controlled change is canceled", () => {
    render(
      <Toggle
        aria-label="Controlled"
        pressed
        onPressedChange={(_next, details) => details.cancel()}
      />,
    );
    const toggle = pressToggle("Controlled");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("hands render the pressed state", () => {
    render(
      <Toggle
        aria-label="Rendered"
        defaultPressed
        render={(props, state) => (
          <button {...(props as object)} data-state={state.pressed ? "on" : "off"} />
        )}
      />,
    );
    expect(pressToggle("Rendered").getAttribute("data-state")).toBe("on");
  });
});

describe("ToggleGroup", () => {
  it("replaces the pressed value on press and reports document order", () => {
    const onValueChange = vi.fn();
    render(
      <ToggleGroup name="fmt" defaultValue={["bold"]} onValueChange={onValueChange}>
        <Toggle value="bold" aria-label="Bold">Bold</Toggle>
        <Toggle value="italic" aria-label="Italic">Italic</Toggle>
      </ToggleGroup>,
    );
    fireEvent.click(pressToggle("Bold"));
    fireEvent.click(pressToggle("Italic"));
    expect(pressToggle("Bold").getAttribute("aria-pressed")).toBe("false");
    expect(pressToggle("Italic").getAttribute("aria-pressed")).toBe("true");
    expect(onValueChange).toHaveBeenLastCalledWith(["italic"], expect.anything());
  });

  it("keeps several pressed with multiple", () => {
    const onValueChange = vi.fn();
    render(
      <ToggleGroup name="fmt" multiple defaultValue={[]} onValueChange={onValueChange}>
        <Toggle value="bold" aria-label="Bold">Bold</Toggle>
        <Toggle value="italic" aria-label="Italic">Italic</Toggle>
      </ToggleGroup>,
    );
    fireEvent.click(pressToggle("Bold"));
    fireEvent.click(pressToggle("Italic"));
    expect(pressToggle("Bold").getAttribute("aria-pressed")).toBe("true");
    expect(pressToggle("Italic").getAttribute("aria-pressed")).toBe("true");
    expect(onValueChange).toHaveBeenLastCalledWith(["bold", "italic"], expect.anything());
  });

  it("moves focus only with arrow keys, never pressing", () => {
    render(
      <ToggleGroup name="fmt" defaultValue={["bold"]}>
        <Toggle value="bold" aria-label="Bold">Bold</Toggle>
        <Toggle value="italic" aria-label="Italic">Italic</Toggle>
      </ToggleGroup>,
    );
    const bold = pressToggle("Bold");
    const italic = pressToggle("Italic");
    expect(bold.getAttribute("tabindex")).toBe("0");
    expect(italic.getAttribute("tabindex")).toBe("-1");
    fireEvent.keyDown(bold, { key: "ArrowRight" });
    expect(document.activeElement).toBe(italic);
    expect(italic.getAttribute("aria-pressed")).toBe("false");
    expect(bold.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps one pressed with deselectable={false}", () => {
    render(
      <ToggleGroup name="fmt" defaultValue={["bold"]} deselectable={false}>
        <Toggle value="bold" aria-label="Bold">Bold</Toggle>
      </ToggleGroup>,
    );
    fireEvent.click(pressToggle("Bold"));
    expect(pressToggle("Bold").getAttribute("aria-pressed")).toBe("true");
  });

  it("reaches a disabled item with arrows but never presses it", () => {
    render(
      <ToggleGroup name="fmt" multiple defaultValue={[]}>
        <Toggle value="bold" aria-label="Bold">Bold</Toggle>
        <Toggle value="italic" aria-label="Italic" disabled>
          Italic
        </Toggle>
      </ToggleGroup>,
    );
    fireEvent.keyDown(pressToggle("Bold"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(pressToggle("Italic"));
    fireEvent.click(pressToggle("Italic"));
    expect(pressToggle("Italic").getAttribute("aria-pressed")).toBe("false");
  });

  it("wraps with loop and stops at the ends without it", () => {
    const { unmount } = render(
      <ToggleGroup name="fmt" defaultValue={["bold"]}>
        <Toggle value="bold" aria-label="Bold">Bold</Toggle>
        <Toggle value="italic" aria-label="Italic">Italic</Toggle>
      </ToggleGroup>,
    );
    fireEvent.keyDown(pressToggle("Italic"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(pressToggle("Bold"));
    unmount();
    render(
      <ToggleGroup name="fmt" defaultValue={["bold"]} loop={false}>
        <Toggle value="bold" aria-label="Bold">Bold</Toggle>
        <Toggle value="italic" aria-label="Italic">Italic</Toggle>
      </ToggleGroup>,
    );
    pressToggle("Italic").focus();
    fireEvent.keyDown(pressToggle("Italic"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(pressToggle("Italic"));
  });

  it("moves with Up/Down when vertical", () => {
    render(
      <ToggleGroup
        name="fmt"
        orientation="vertical"
        defaultValue={["bold"]}
      >
        <Toggle value="bold" aria-label="Bold">Bold</Toggle>
        <Toggle value="italic" aria-label="Italic">Italic</Toggle>
      </ToggleGroup>,
    );
    fireEvent.keyDown(pressToggle("Bold"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(pressToggle("Italic"));
  });
});
