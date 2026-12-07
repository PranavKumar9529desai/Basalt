import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "../ui/dropdown-menu";
import { Popover, PopoverContent } from "../ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectPopup,
  SelectPositioner,
} from "../ui/select";

describe("viewport-safe positioning primitives", () => {
  afterEach(() => {
    cleanup();
  });

  it("PopoverContent applies bounded max-height and scrollable overflow", () => {
    render(
      <Popover open>
        <PopoverContent>
          <div>Popover body</div>
        </PopoverContent>
      </Popover>,
    );

    const popup = screen.getByText("Popover body").closest("[data-slot='popover-content']");
    expect(popup).toBeTruthy();
    expect(popup?.className).toContain("overflow-y-auto");
    expect(popup?.className).toContain("max-h-");
    expect(popup?.className).toContain("w-auto");
    expect(popup?.className).not.toContain("w-72");
  });

  it("DropdownMenuContent applies bounded max-height and scrollable overflow", () => {
    render(
      <DropdownMenu open>
        <DropdownMenuContent>
          <DropdownMenuItem>Action</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const popup = screen.getByText("Action").closest("[data-slot='dropdown-menu-content']");
    expect(popup).toBeTruthy();
    expect(popup?.className).toContain("overflow-y-auto");
    expect(popup?.className).toContain("max-h-");
  });

  it("SelectPopup and SelectContent apply bounded max-height and scrollable overflow", () => {
    render(
      <Select.Root open>
        <SelectPositioner>
          <SelectPopup>
            <SelectItem value="a">Option A</SelectItem>
          </SelectPopup>
        </SelectPositioner>
      </Select.Root>,
    );

    const popup = screen.getByText("Option A").closest("[data-slot='select-popup']");
    expect(popup).toBeTruthy();
    expect(popup?.className).toContain("overflow-y-auto");
    expect(popup?.className).toContain("max-h-");

    cleanup();

    render(
      <Select.Root open>
        <SelectContent>
          <SelectItem value="b">Option B</SelectItem>
        </SelectContent>
      </Select.Root>,
    );

    const contentPopup = screen.getByText("Option B").closest("[data-slot='select-popup']");
    expect(contentPopup).toBeTruthy();
    expect(contentPopup?.className).toContain("overflow-y-auto");
    expect(contentPopup?.className).toContain("max-h-");
  });
});
