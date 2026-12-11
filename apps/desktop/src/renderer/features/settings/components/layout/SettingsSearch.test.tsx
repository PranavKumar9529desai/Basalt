import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SettingsSearch } from "./SettingsSearch";

function ControlledSettingsSearch() {
  const [value, setValue] = useState("theme");
  return <SettingsSearch value={value} onChange={setValue} />;
}

describe("SettingsSearch", () => {
  it("names the search input for assistive technology and agents", () => {
    render(<SettingsSearch value="" onChange={vi.fn()} />);
    expect(screen.getByLabelText("Search settings")).toBeTruthy();
  });

  it("keeps focus in the field when the clear button empties it", () => {
    render(<ControlledSettingsSearch />);
    const input = screen.getByLabelText("Search settings") as HTMLInputElement;
    input.focus();

    fireEvent.click(
      screen.getByRole("button", { name: "Clear settings search" }),
    );

    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("clears a filled field on Escape and keeps focus", () => {
    render(<ControlledSettingsSearch />);
    const input = screen.getByLabelText("Search settings") as HTMLInputElement;
    input.focus();

    fireEvent.keyDown(input, { key: "Escape" });

    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });

  it("focuses on mount when autoFocus is set", () => {
    // eslint-disable-next-line jsx-a11y/no-autofocus -- the probe asserts the settings mount-focus behavior
    render(<SettingsSearch value="" onChange={vi.fn()} autoFocus />);
    expect(document.activeElement).toBe(screen.getByLabelText("Search settings"));
  });
});
