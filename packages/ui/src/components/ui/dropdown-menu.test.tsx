import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  createMenuController,
} from "./dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import {
  MenuSubAdapter as DropdownMenuSub,
  MenuSubContentAdapter as DropdownMenuSubContent,
  MenuSubTriggerAdapter as DropdownMenuSubTrigger,
} from "./menu-shared";

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = () => undefined;
Element.prototype.checkVisibility = () => true;

function menuItem(name: string): HTMLElement {
  return screen.getByRole("menuitem", { name, hidden: true });
}

function expectMenuClosed() {
  return waitFor(() => {
    expect(document.querySelector("[role='menu']")).toBeNull();
  });
}

function BasicMenu({
  onSelect,
  onClick,
}: {
  onSelect?: (event: Event) => void;
  onClick?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>Open actions</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={onSelect} onClick={onClick}>
          Apple
        </DropdownMenuItem>
        <DropdownMenuItem disabled>Banana</DropdownMenuItem>
        <DropdownMenuItem>Cherry</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

async function openBasicMenu() {
  fireEvent.click(screen.getByRole("button", { name: "Open actions" }));
  const first = menuItem("Apple");
  fireEvent.keyDown(first, { key: "ArrowDown" });
  await waitFor(() => {
    expect(document.activeElement).toBe(first);
  });
  return first;
}

describe("DropdownMenu", () => {
  it("renders trigger content through a render element inside a tooltip trigger", async () => {
    render(
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={<Button type="button" aria-label="Switch vault" />}
              >
                My vault
              </DropdownMenuTrigger>
            }
          />
          <TooltipContent side="top">/vaults/my</TooltipContent>
        </Tooltip>
        <DropdownMenuContent>
          <DropdownMenuItem>Other vault</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const trigger = screen.getByRole("button", { name: "Switch vault" });
    expect(trigger.textContent).toContain("My vault");

    fireEvent.click(trigger);
    expect(menuItem("Other vault")).toBeTruthy();
    expect(
      document.querySelector("[data-slot='dropdown-menu-content']"),
    ).toBeTruthy();
  });

  it("opens from a plain trigger with id and className hooks", async () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger id="kind-picker" className="kind-trigger">
          Pick a kind
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Note</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const trigger = screen.getByRole("button", { name: "Pick a kind" });
    expect(trigger.id).toBe("kind-picker");
    expect(trigger.className).toContain("kind-trigger");
    fireEvent.click(trigger);
    expect(menuItem("Note")).toBeTruthy();
  });

  it("marks destructive items for agent confirmation and leaves normal items unmarked", async () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Delete menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Open</DropdownMenuItem>
          <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete menu" }));

    expect(menuItem("Open").hasAttribute("data-agent-confirm")).toBe(false);
    const destructive = menuItem("Delete");
    expect(destructive.hasAttribute("data-agent-confirm")).toBe(true);
    expect(destructive.getAttribute("data-agent-confirm")).toBe(
      "Destructive action",
    );
  });

  it("lets an explicit data-agent-confirm win over the destructive default", async () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Delete view menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            variant="destructive"
            data-agent-confirm={`Deletes the "Main" view`}
          >
            Delete view
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete view menu" }));

    expect(menuItem("Delete view").getAttribute("data-agent-confirm")).toBe(
      'Deletes the "Main" view',
    );
  });

  it("wraps arrow navigation and finds items by typeahead", async () => {
    render(<BasicMenu />);
    await openBasicMenu();

    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Banana");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Cherry");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Apple");

    fireEvent.keyDown(document.activeElement!, { key: "c" });
    expect(document.activeElement?.textContent).toBe("Cherry");
  });

  it("activates the highlighted item with Enter, closes, and returns focus", async () => {
    const onSelect = vi.fn<(event: Event) => void>();
    const onClick = vi.fn();
    render(<BasicMenu onSelect={onSelect} onClick={onClick} />);
    const trigger = screen.getByRole("button", { name: "Open actions" });
    await openBasicMenu();

    fireEvent.keyDown(document.activeElement!, { key: "Enter" });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toBeInstanceOf(Event);
    await expectMenuClosed();
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
  });

  it("calls item onClick handlers and closes on click selection", async () => {
    const onClick = vi.fn();
    render(<BasicMenu onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Open actions" }));

    fireEvent.click(menuItem("Apple"));

    expect(onClick).toHaveBeenCalledTimes(1);
    await expectMenuClosed();
  });

  it("reports the escape-key reason and closes on Escape", async () => {
    const onOpenChange = vi.fn<
      (open: boolean, details: { reason: string }) => void
    >();
    render(
      <DropdownMenu onOpenChange={onOpenChange}>
        <DropdownMenuTrigger>Esc menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Only</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Esc menu" }));
    const item = menuItem("Only");
    fireEvent.keyDown(item, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    await expectMenuClosed();
    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: "escape-key" }),
    );
  });

  it("does not activate a disabled item by click or Enter", async () => {
    const onSelect = vi.fn();
    const onClick = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Guarded</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem disabled onSelect={onSelect} onClick={onClick}>
            Locked action
          </DropdownMenuItem>
          <DropdownMenuItem>Free action</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Guarded" }));
    const locked = menuItem("Locked action");

    fireEvent.click(locked);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.keyDown(locked, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
    expect(document.querySelector("[role='menu']")).toBeTruthy();
  });

  it("keeps the menu open for a closeOnSelect={false} item", async () => {
    const onClick = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Stay open</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem closeOnSelect={false} onClick={onClick}>
            New folder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Stay open" }));

    fireEvent.click(menuItem("New folder"));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[role='menu']")).toBeTruthy();
  });

  it("toggles checkbox items while the menu stays open", async () => {
    const onCheckedChange = vi.fn();
    const onClick = vi.fn();
    function Harness() {
      const [checked, setChecked] = useState(false);
      return (
        <DropdownMenu>
          <DropdownMenuTrigger>View toggles</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuCheckboxItem
              checked={checked}
              onCheckedChange={(next) => {
                onCheckedChange(next);
                setChecked(next);
              }}
              onClick={onClick}
            >
              Line numbers
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "View toggles" }));
    const item = screen.getByRole("menuitemcheckbox", {
      name: "Line numbers",
      hidden: true,
    });
    expect(item.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(item);

    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(item.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("[role='menu']")).toBeTruthy();
  });

  it("selects radio items through the group value", async () => {
    const onValueChange = vi.fn();
    function Harness() {
      const [value, setValue] = useState<string>("count-desc");
      return (
        <DropdownMenu>
          <DropdownMenuTrigger>Sort order</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuRadioGroup
              value={value}
              onValueChange={(next) => {
                onValueChange(next);
                setValue(next);
              }}
            >
              <DropdownMenuRadioItem value="count-desc">
                Count (high to low)
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="name-asc">
                Name (A to Z)
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Sort order" }));
    const target = screen.getByRole("menuitemradio", {
      name: "Name (A to Z)",
      hidden: true,
    });

    fireEvent.click(target);

    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith("name-asc");
    expect(target.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("[role='menu']")).toBeTruthy();
  });

  it("opens submenus with ArrowRight and Escape returns to the parent item", async () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Edit</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Undo</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger slot="dropdown-menu-sub-trigger">Find</DropdownMenuSubTrigger>
            <DropdownMenuSubContent slot="dropdown-menu-sub-content" surface="dropdown">
              <DropdownMenuItem>Find next</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem>Redo</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const undo = menuItem("Undo");
    fireEvent.keyDown(undo, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(undo));

    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    const subTrigger = menuItem("Find");
    await waitFor(() => expect(document.activeElement).toBe(subTrigger));

    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    const leaf = menuItem("Find next");
    await waitFor(() => expect(document.activeElement).toBe(leaf));

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("menuitem", { name: "Find next", hidden: true })).toBeNull();
    });
    expect(menuItem("Undo")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(subTrigger));

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await expectMenuClosed();
  });

  it("renders controlled content anchored to an element", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);
      return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <button
            type="button"
            ref={setAnchorEl}
            onClick={() => setOpen((v) => !v)}
          >
            Settings anchor
          </button>
          <DropdownMenuContent anchor={anchorEl ?? undefined} side="left">
            <DropdownMenuItem>Anchored item</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Settings anchor" }));

    expect(menuItem("Anchored item")).toBeTruthy();
    const content = document.querySelector(
      "[data-slot='dropdown-menu-content']",
    );
    expect(content?.className).toContain("overflow-y-auto");
    expect(content?.className).toContain("max-h-");
  });
  it("opens through a vendor controller and forwards full details", async () => {
    const controller = createMenuController();
    const onOpenChange = vi.fn();
    render(
      <DropdownMenu controller={controller} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger>Controller menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Controlled item</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(controller.isOpen()).toBe(false);
    act(() => {
      expect(controller.setOpen(true)).toBe(true);
    });
    expect(controller.isOpen()).toBe(true);
    expect(menuItem("Controlled item")).toBeTruthy();
    const details = onOpenChange.mock.calls[0]?.[1] as {
      reason: string;
      source: string;
      cancel: unknown;
    };
    expect(details.reason).toBe("imperative");
    expect(typeof details.source).toBe("string");
    expect(typeof details.cancel).toBe("function");
    act(() => {
      expect(controller.setOpen(false)).toBe(true);
    });
    await expectMenuClosed();
  });
});
