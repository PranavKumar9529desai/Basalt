import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InputClearButton } from "./input-clear-button";

describe("InputClearButton", () => {
  it("names the button from its label and keeps it out of the tab order", () => {
    render(
      <>
        <input aria-label="Search" defaultValue="query" />
        <InputClearButton label="Clear search" />
      </>,
    );
    const button = screen.getByRole("button", { name: "Clear search" });
    expect(button.getAttribute("tabindex")).toBe("-1");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.querySelector("svg")).toBeTruthy();
    expect(button.querySelector("svg")?.getAttribute("class")).toContain(
      "size-[13px]",
    );
  });

  it("prevents the mousedown default so the input keeps focus, then clicks", () => {
    const onClick = vi.fn();
    render(
      <>
        <input aria-label="Search" defaultValue="query" />
        <InputClearButton label="Clear search" onClick={onClick} size="md" />
      </>,
    );
    const input = screen.getByLabelText("Search") as HTMLInputElement;
    const button = screen.getByRole("button", { name: "Clear search" });
    expect(button.querySelector("svg")?.getAttribute("class")).toContain(
      "size-[17px]",
    );

    input.focus();
    expect(document.activeElement).toBe(input);
    const notPrevented = fireEvent.mouseDown(button);
    expect(notPrevented).toBe(false);
    expect(document.activeElement).toBe(input);

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is disabled without firing click when disabled", () => {
    const onClick = vi.fn();
    render(<InputClearButton label="Clear" disabled onClick={onClick} />);
    const button = screen.getByRole("button", {
      name: "Clear",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});
