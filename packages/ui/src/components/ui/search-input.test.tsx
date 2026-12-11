import { fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { SearchInput } from "./search-input";

describe("SearchInput ref forwarding (Phase 0 probe)", () => {
  it("forwards a ref to the inner input element", () => {
    const ref = createRef<HTMLInputElement>();
    render(<SearchInput ref={ref} aria-label="Probe search" placeholder="Search..." />);
    const input = screen.getByLabelText("Probe search");
    expect(ref.current).not.toBeNull();
    expect(ref.current).toBe(input);
  });
  it("shows the clear button only with a value and an onClear handler", () => {
    const { rerender } = render(
      <SearchInput aria-label="Search notes" value="" onClear={() => undefined} />,
    );
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();

    rerender(
      <SearchInput aria-label="Search notes" value="query" onClear={() => undefined} />,
    );
    expect(screen.getByRole("button", { name: "Clear search" })).toBeTruthy();
  });

  it("forces the clear button with showClear when empty", () => {
    render(
      <SearchInput
        aria-label="Search notes"
        value=""
        showClear
        onClear={() => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: "Clear search" })).toBeTruthy();
  });

  it("calls onClear from the clear button with the default label", () => {
    const onClear = vi.fn();
    render(
      <SearchInput aria-label="Search notes" value="query" onClear={onClear} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("uses a caller clearLabel and reserves right padding for the button", () => {
    const { rerender } = render(
      <SearchInput
        aria-label="Search notes"
        value="query"
        onClear={() => undefined}
        clearLabel="Close search"
      />,
    );
    expect(screen.getByRole("button", { name: "Close search" })).toBeTruthy();
    expect(screen.getByLabelText("Search notes").className).toContain("pr-7");

    rerender(<SearchInput aria-label="Search notes" value="query" />);
    expect(screen.getByLabelText("Search notes").className).toContain("pr-2");
    expect(screen.queryByRole("button", { name: "Close search" })).toBeNull();
  });

  it("places the leading search icon outside the tab order", () => {
    const { container } = render(
      <SearchInput aria-label="Search notes" placeholder="Search..." />,
    );
    const icon = container.querySelector("svg");
    expect(icon).toBeTruthy();
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByLabelText("Search notes").getAttribute("placeholder")).toBe(
      "Search...",
    );
    expect(
      container
        .querySelector("div")
        ?.className,
    ).toContain("relative");
  });
});
