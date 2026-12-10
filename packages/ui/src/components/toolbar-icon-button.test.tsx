import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolbarIconButton } from "./toolbar-icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = () => undefined;
Element.prototype.checkVisibility = () => true;

afterEach(cleanup);

describe("ToolbarIconButton", () => {
  it("fires click on the simple path and names the button from the label", () => {
    const onClick = vi.fn();
    render(
      <ToolbarIconButton
        label="New note"
        icon={<span>plus-icon</span>}
        onClick={onClick}
      />,
    );

    const button = screen.getByRole("button", { name: "New note" });
    expect(button.getAttribute("aria-label")).toBe("New note");
    expect(button.textContent).toContain("plus-icon");
    expect(
      screen.getByRole("tooltip", { hidden: true }).textContent,
    ).toContain("New note");

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("forwards the click event to an event-reading handler", () => {
    const seen: string[] = [];
    render(
      <ToolbarIconButton
        label="Event button"
        icon={<span>event-icon</span>}
        onClick={(event) => {
          seen.push(event.type);
          seen.push(event.currentTarget.getAttribute("aria-label") ?? "");
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Event button" }));
    expect(seen).toEqual(["click", "Event button"]);
  });

  it("uses ariaLabel for the accessible name when it differs from the tooltip text", () => {
    render(
      <ToolbarIconButton
        label="/vaults/my"
        ariaLabel="Switch vault (my)"
        icon={<span>selector-icon</span>}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Switch vault (my)" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("tooltip", { hidden: true }).textContent,
    ).toContain("/vaults/my");
  });

  it("passes button attributes through to the built button", () => {
    render(
      <ToolbarIconButton
        label="Dock tab"
        icon={<span>tab-icon</span>}
        data-dock-tab-id="tab-1"
        aria-current="true"
      />,
    );

    const button = screen.getByRole("button", { name: "Dock tab" });
    expect(button.getAttribute("data-dock-tab-id")).toBe("tab-1");
    expect(button.getAttribute("aria-current")).toBe("true");
  });

  it("applies the active state to the built button", () => {
    render(
      <ToolbarIconButton label="Filter" icon={<span>f</span>} active />,
    );

    const button = screen.getByRole("button", { name: "Filter" });
    expect(button.className).toContain("bg-[var(--sat-surface-3)]");
    expect(button.className).toContain("text-[var(--sat-accent-primary)]");
  });

  it("renders aria-pressed from the pressed prop", () => {
    render(
      <ToolbarIconButton label="Toggle filter" icon={<span>t</span>} pressed />,
    );

    const button = screen.getByRole("button", { name: "Toggle filter" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  it("renders aria-pressed=false when pressed is false", () => {
    render(
      <ToolbarIconButton
        label="Toggle filter"
        icon={<span>t</span>}
        pressed={false}
      />,
    );

    const button = screen.getByRole("button", { name: "Toggle filter" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders no aria-pressed when only active is set", () => {
    render(
      <ToolbarIconButton label="Filter" icon={<span>f</span>} active />,
    );

    const button = screen.getByRole("button", { name: "Filter" });
    expect(button.hasAttribute("aria-pressed")).toBe(false);
    expect(button.className).toContain("bg-[var(--sat-surface-3)]");
  });

  it("renders no aria-pressed by default", () => {
    render(<ToolbarIconButton label="Plain" icon={<span>p</span>} />);

    const button = screen.getByRole("button", { name: "Plain" });
    expect(button.hasAttribute("aria-pressed")).toBe(false);
  });

  it("pressed wins over a pass-through aria-pressed", () => {
    const passThrough = { "aria-pressed": false as const };
    render(
      <ToolbarIconButton
        label="Toggle filter"
        icon={<span>t</span>}
        {...passThrough}
        pressed
      />,
    );

    const button = screen.getByRole("button", { name: "Toggle filter" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  it("pressed=false wins over a pass-through aria-pressed=true", () => {
    const passThrough = { "aria-pressed": true as const };
    render(
      <ToolbarIconButton
        label="Toggle filter"
        icon={<span>t</span>}
        {...passThrough}
        pressed={false}
      />,
    );

    const button = screen.getByRole("button", { name: "Toggle filter" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("pass-through aria-pressed applies when pressed is undefined", () => {
    const passThrough = { "aria-pressed": true as const };
    render(
      <ToolbarIconButton
        label="Toggle filter"
        icon={<span>t</span>}
        {...passThrough}
      />,
    );

    const button = screen.getByRole("button", { name: "Toggle filter" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  it("blocks the click and the composed menu when disabled", () => {
    const onClick = vi.fn();
    render(
      <DropdownMenu>
        <ToolbarIconButton
          label="Change sort order"
          icon={<span>sort-icon</span>}
          onClick={onClick}
          disabled
          composeTrigger={(trigger) => (
            <DropdownMenuTrigger render={trigger} />
          )}
        />
        <DropdownMenuContent>
          <DropdownMenuItem>Relevance</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const button = screen.getByRole("button", { name: "Change sort order" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect((button as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(screen.queryByRole("menuitem", { name: "Relevance" })).toBeNull();
  });

  it("keeps a disabled labelled button focusable so its tooltip stays reachable", () => {
    render(
      <ToolbarIconButton
        label="Unavailable action"
        icon={<span>blocked-icon</span>}
        disabled
        onClick={() => {}}
      />,
    );

    const button = screen.getByRole("button", { name: "Unavailable action" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    button.focus();
    expect(document.activeElement).toBe(button);
    expect(
      screen.getByRole("tooltip", { hidden: true }).textContent,
    ).toContain("Unavailable action");
  });

  it("opens the composed dropdown menu and keeps icon and onClick on the built button", () => {
    const onClick = vi.fn();
    render(
      <DropdownMenu>
        <ToolbarIconButton
          label="Change sort order"
          icon={<span>sort-icon</span>}
          onClick={onClick}
          composeTrigger={(trigger) => (
            <DropdownMenuTrigger render={trigger} />
          )}
        />
        <DropdownMenuContent>
          <DropdownMenuItem>Relevance</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const button = screen.getByRole("button", { name: "Change sort order" });
    expect(button.textContent).toContain("sort-icon");

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("menuitem", { name: "Relevance" })).toBeTruthy();
  });
});
