import { fireEvent, render, screen } from "@testing-library/react";
import { createRef, type ButtonHTMLAttributes, type MouseEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, UnstyledButton, buttonVariants } from "./button";

describe("Button", () => {
  it("renders the default variant contract", () => {
    render(<Button>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("data-slot")).toBe("button");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.className).toContain("bg-primary");
    expect(button.className).toContain("text-primary-foreground");
    expect(button.className).toContain("h-[30px]");
  });

  it("renders the sat-primary variant contract", () => {
    render(<Button variant="sat-primary">Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.className).toContain("bg-[var(--sat-accent-primary)]");
    expect(button.className).toContain("text-[var(--sat-text-inverse)]");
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
    const onClick = vi.fn((event: MouseEvent<HTMLButtonElement>) => {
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
    expect(link.className).toContain("bg-primary");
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

describe("buttonVariants", () => {
  it("returns the default variant and size strings", () => {
    expect(buttonVariants()).toContain("bg-primary");
    expect(buttonVariants()).toContain("h-[30px]");
    expect(buttonVariants({ variant: "default", size: "default" })).toBe(
      buttonVariants(),
    );
  });

  it("returns the sat-primary strings", () => {
    expect(buttonVariants({ variant: "sat-primary" })).toContain(
      "bg-[var(--sat-accent-primary)]",
    );
    expect(buttonVariants({ variant: "sat-primary" })).toContain(
      "text-[var(--sat-text-inverse)]",
    );
    expect(buttonVariants({ variant: "sat-primary", size: "icon-sm" })).toContain(
      "size-7",
    );
  });
});
