import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "./context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = () => undefined;
Element.prototype.checkVisibility = () => true;

function expectMenuClosed() {
  return waitFor(() => {
    expect(document.querySelector("[role='menu']")).toBeNull();
  });
}

describe("ContextMenu", () => {
  it("opens at the pointer on a contextmenu event over the trigger area", async () => {
    const onAction = vi.fn();
    render(
      <ContextMenu>
        <ContextMenuTrigger>
          <div>Right-click area</div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onClick={onAction}>Refresh</ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled>Locked</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );

    fireEvent.contextMenu(screen.getByText("Right-click area"));

    const item = screen.getByRole("menuitem", { name: "Refresh", hidden: true });
    expect(item).toBeTruthy();
    expect(
      document.querySelector("[data-slot='context-menu-content']"),
    ).toBeTruthy();

    fireEvent.click(item);
    expect(onAction).toHaveBeenCalledTimes(1);
    await expectMenuClosed();
  });

  it("marks destructive items for agent confirmation and leaves normal items unmarked", async () => {
    render(
      <ContextMenu>
        <ContextMenuTrigger>
          <div>Delete area</div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>Open</ContextMenuItem>
          <ContextMenuItem variant="destructive">Delete</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );

    fireEvent.contextMenu(screen.getByText("Delete area"));

    const normal = screen.getByRole("menuitem", { name: "Open", hidden: true });
    expect(normal.hasAttribute("data-agent-confirm")).toBe(false);
    const destructive = screen.getByRole("menuitem", {
      name: "Delete",
      hidden: true,
    });
    expect(destructive.hasAttribute("data-agent-confirm")).toBe(true);
    expect(destructive.getAttribute("data-agent-confirm")).toBe(
      "Destructive action",
    );
  });

  it("lets an explicit data-agent-confirm win over the destructive default", async () => {
    render(
      <ContextMenu>
        <ContextMenuTrigger>
          <div>Bookmark area</div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem
            variant="destructive"
            data-agent-confirm={`Removes the "Note" bookmark`}
          >
            Remove bookmark
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );

    fireEvent.contextMenu(screen.getByText("Bookmark area"));

    const item = screen.getByRole("menuitem", {
      name: "Remove bookmark",
      hidden: true,
    });
    expect(item.getAttribute("data-agent-confirm")).toBe(
      'Removes the "Note" bookmark',
    );
  });

  it("opens from the focused trigger through the event browsers dispatch for Shift+F10", async () => {
    // Browsers turn Shift+F10 (and the ContextMenu key) into a contextmenu
    // event on the focused element; the menu trigger opens from that event.
    render(
      <ContextMenu>
        <ContextMenuTrigger tabIndex={0}>
          <div>Keyboard area</div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>Keyboard action</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );

    const trigger = screen.getByText("Keyboard area").parentElement!;
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.contextMenu(trigger);

    expect(
      screen.getByRole("menuitem", { name: "Keyboard action", hidden: true }),
    ).toBeTruthy();
  });

  it("composes a context trigger around a tooltip trigger and button", async () => {
    render(
      <ContextMenu>
        <Tooltip>
          <ContextMenuTrigger
            render={
              <TooltipTrigger
                render={
                  <Button type="button" aria-label="Dock tab" />
                }
              />
            }
          >
            Tab icon
          </ContextMenuTrigger>
          <TooltipContent side="bottom">Dock tab</TooltipContent>
        </Tooltip>
        <ContextMenuContent>
          <ContextMenuItem>Pin tab</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );

    const tab = screen.getByRole("button", { name: "Dock tab" });
    fireEvent.contextMenu(tab);

    expect(
      screen.getByRole("menuitem", { name: "Pin tab", hidden: true }),
    ).toBeTruthy();
  });

  it("keeps checkbox toggles open while reporting through onClick", async () => {
    const onToggle = vi.fn();
    function Harness() {
      const [checked, setChecked] = useState(false);
      return (
        <ContextMenu>
          <ContextMenuTrigger>
            <div>Editor surface</div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuCheckboxItem
              checked={checked}
              onClick={() => {
                onToggle();
                setChecked((v) => !v);
              }}
            >
              Wrap words
            </ContextMenuCheckboxItem>
          </ContextMenuContent>
        </ContextMenu>
      );
    }
    render(<Harness />);
    fireEvent.contextMenu(screen.getByText("Editor surface"));
    const item = screen.getByRole("menuitemcheckbox", {
      name: "Wrap words",
      hidden: true,
    });

    fireEvent.click(item);

    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(item.getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("[role='menu']")).toBeTruthy();
  });

  it("positions controlled content at a fabricated anchor point", async () => {
    const onOpenChange = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      const anchor = {
        getBoundingClientRect: () => new DOMRect(24, 48, 0, 0),
      };
      return (
        <ContextMenu
          open={open}
          onOpenChange={(next, details) => {
            onOpenChange(next, details);
            setOpen(next);
          }}
        >
          <ContextMenuContent anchor={anchor}>
            <ContextMenuItem>Point action</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      );
    }
    render(<Harness />);
    const item = screen.getByRole("menuitem", {
      name: "Point action",
      hidden: true,
    });
    expect(item).toBeTruthy();

    fireEvent.keyDown(item, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    await expectMenuClosed();
    expect(onOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: "escape-key" }),
    );
  });
});
