import { fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ButtonHTMLAttributes, type MouseEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, UnstyledButton } from "./button";

describe("Button", () => {
  it("renders the default variant contract", () => {
    render(<Button>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("data-slot")).toBe("button");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.className).toContain("bg-[var(--sat-accent-fill)]");
    expect(button.className).toContain("text-[var(--sat-text-on-accent)]");
    expect(button.className).toContain("h-[30px]");
  });

  it("renders the canonical ghost variant with the sat-ghost visual", () => {
    render(<Button variant="ghost">Ghost</Button>);
    const button = screen.getByRole("button", { name: "Ghost" });
    expect(button.className).toContain("text-[var(--sat-text-secondary)]");
    expect(button.className).toContain("hover:text-[var(--sat-text-primary)]");
    expect(button.className).toContain(
      "hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_6%,transparent)]",
    );
    expect(button.className).not.toContain("hover:bg-[var(--sat-surface-3)]");
  });

  it("renders the canonical destructive variant as a solid danger fill", () => {
    render(<Button variant="destructive">Delete</Button>);
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button.className).toContain("bg-[var(--sat-state-danger)]");
    expect(button.className).toContain("text-[var(--sat-text-inverse)]");
    expect(button.className).toContain("hover:opacity-90");
    expect(button.className).not.toContain("bg-[var(--sat-state-danger)]/10");
  });

  it("no longer exposes the legacy sat/link variants", () => {
    const classesFor = (variant: string) => {
      const { container, unmount } = render(
        <Button variant={variant as never}>Probe</Button>,
      );
      const className = container.querySelector("button")?.className;
      unmount();
      return className;
    };
    const unregistered = classesFor("__unregistered__");
    for (const variant of [
      "sat-primary",
      "sat-ghost",
      "sat-destructive",
      "link",
    ]) {
      expect(classesFor(variant)).toBe(unregistered);
    }
  });

  it("renders icon size classes", () => {
    render(
      <>
        <Button size="icon" aria-label="Icon" />
        <Button size="icon-sm" aria-label="Small icon" />
        <Button size="icon-xs" aria-label="Extra small icon" />
      </>,
    );
    expect(
      screen.getByRole("button", { name: "Icon" }).className,
    ).toContain("size-8");
    expect(
      screen.getByRole("button", { name: "Small icon" }).className,
    ).toContain("size-7");
    expect(
      screen.getByRole("button", { name: "Extra small icon" }).className,
    ).toContain("size-6");
  });

  it("fires the click handler", () => {
    const onClick = vi.fn(() => {});
    render(<Button onClick={onClick}>Save</Button>);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("blocks clicks when disabled", () => {
    const onClick = vi.fn(() => {});
    render(
      <Button disabled onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.hasAttribute("data-disabled")).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("renders as an anchor through render", () => {
    const onClick = vi.fn((event: MouseEvent<HTMLElement>) => {
      event.preventDefault();
    });
    render(
      <Button render={<a href="#details">Details</a>} onClick={onClick} />,
    );
    const link = screen.getByRole("link", { name: "Details" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("#details");
    expect(link.getAttribute("data-slot")).toBe("button");
    expect(link.getAttribute("type")).toBeNull();
    expect(link.className).toContain("bg-[var(--sat-accent-fill)]");
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("passes aria-expanded through", () => {
    render(<Button aria-expanded={true}>Save</Button>);
    expect(
      screen.getByRole("button", { name: "Save" }).getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("forwards ref to the button element", () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Save</Button>);
    expect(ref.current).toBe(screen.getByRole("button", { name: "Save" }));
  });

  it("renders through a render function with button state", () => {
    render(
      <Button
        render={(props, state) => (
          <button
            {...(props as ButtonHTMLAttributes<HTMLButtonElement>)}
            data-state={state.disabled ? "disabled" : "enabled"}
          />
        )}
      >
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("data-state")).toBe("enabled");
  });
});

describe("UnstyledButton", () => {
  it("renders chrome-free with the unstyled slot and button type", () => {
    render(<UnstyledButton>Card</UnstyledButton>);
    const button = screen.getByRole("button", { name: "Card" });
    expect(button.getAttribute("data-slot")).toBe("unstyled-button");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.className).toContain("select-none");
    expect(button.className).not.toContain("bg-primary");
    expect(button.className).not.toContain("h-[30px]");
    expect(button.className).not.toContain("inline-flex");
  });
});
