import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, useState } from "react";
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

  it("calls onClear from the clear button with the default label", async () => {
    const onClear = vi.fn();
    render(
      <SearchInput aria-label="Search notes" value="query" onClear={onClear} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    await waitFor(() => expect(onClear).toHaveBeenCalledTimes(1));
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

function ControlledSearch({
  onClear,
  onEscape,
  events,
  placeholder,
}: {
  onClear?: () => void;
  onEscape?: () => void;
  events?: string[];
  placeholder?: string;
}) {
  const [value, setValue] = useState("query");
  return (
    <SearchInput
      aria-label="Controlled search"
      placeholder={placeholder}
      value={value}
      onChange={(event) => {
        events?.push(`change:${event.target.value}`);
        setValue(event.target.value);
      }}
      onClear={() => {
        events?.push("clear");
        onClear?.();
      }}
      onEscape={onEscape}
    />
  );
}

describe("SearchInput clear and Escape semantics", () => {
  it("clears through the vendor path with onChange first, then onClear, and refocuses", async () => {
    const events: string[] = [];
    render(<ControlledSearch events={events} />);

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));

    await waitFor(() =>
      expect((screen.getByLabelText("Controlled search") as HTMLInputElement).value).toBe(""),
    );
    expect(events).toEqual(["change:", "clear"]);
    expect(document.activeElement).toBe(screen.getByLabelText("Controlled search"));
  });

  it("clears a filled field on Escape without calling onEscape", () => {
    const onEscape = vi.fn();
    render(<ControlledSearch onEscape={onEscape} />);
    const input = screen.getByLabelText("Controlled search") as HTMLInputElement;

    fireEvent.keyDown(input, { key: "Escape" });

    expect(input.value).toBe("");
    expect(onEscape).not.toHaveBeenCalled();
  });

  it("calls onEscape for an empty field without cancelling the event", () => {
    const onEscape = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <SearchInput
        aria-label="Empty search"
        value=""
        onEscape={onEscape}
        onKeyDown={onKeyDown}
      />,
    );
    const input = screen.getByLabelText("Empty search");

    const allowed = fireEvent.keyDown(input, { key: "Escape" });

    expect(allowed).toBe(true);
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });

  it("sizes the field and pads for the leading glyph", () => {
    const { rerender } = render(<SearchInput aria-label="Sized search" value="" />);
    const input = screen.getByLabelText("Sized search");
    expect(input.className).toContain("pl-7");

    rerender(<SearchInput aria-label="Sized search" value="" size="default" />);
    expect(screen.getByLabelText("Sized search").className).toContain("pl-8");

    rerender(<SearchInput aria-label="Sized search" value="" size="lg" />);
    expect(screen.getByLabelText("Sized search").className).toContain("pl-8");

    rerender(<SearchInput aria-label="Sized search" value="" leadingIcon={false} />);
    expect(screen.getByLabelText("Sized search").className).toContain("pl-2");
  });

  it("renders a chrome-less group: no border, surface background, or focus ring", () => {
    render(<SearchInput aria-label="Chrome-less search" value="" />);
    const input = screen.getByLabelText("Chrome-less search");
    const group = input.closest('[data-slot="input-group"]');
    expect(group).toBeTruthy();
    expect(group?.className).not.toContain("border-[var(--sat-layout-border)]");
    expect(group?.className).not.toContain("bg-[var(--sat-surface-1)]");
    expect(group?.className).not.toContain("has-[[data-slot=input]:focus-visible]:ring");
    expect(group?.className).not.toContain("sat-control-focus-ring");
    expect(group?.className).not.toContain("sat-focus-width");
  });

  it("supports autofocus through the native passthrough", () => {
    render(
      // eslint-disable-next-line jsx-a11y/no-autofocus -- the probe asserts the native passthrough
      <SearchInput aria-label="Autofocus search" autoFocus value="" />,
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Autofocus search"));
  });
});
