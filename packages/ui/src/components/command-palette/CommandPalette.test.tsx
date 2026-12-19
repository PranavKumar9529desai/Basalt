import { createElement, forwardRef } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createAgent } from "../ui/agent";
import { createCommandRow } from "./commandRowDom";
import { createCommandPaletteSurface } from "./CommandPaletteSurface";
import type { CommandItemProps } from "./types";

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

const agent = createAgent({ allow: () => true });
const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

function item(overrides: Partial<CommandItemProps> = {}): CommandItemProps {
  return {
    id: "test:cmd",
    name: "Theme: Dark mode",
    ...overrides,
  };
}

describe("CommandItemRow", () => {
  it("rejects unsupported component types in row icons", () => {
    const ForwardIcon = forwardRef<SVGSVGElement>(function ForwardIcon(_props, ref) {
      return createElement("svg", { ref });
    });
    expect(() =>
      createCommandRow(
        {
          item: item({ icon: createElement(ForwardIcon) }),
          index: 0,
          optionId: "cmd-row",
          selected: false,
          select: vi.fn(),
        },
        { onSelect: vi.fn() },
      ),
    ).toThrow(/unsupported React element type/);
  });

  it("splits the first ': ' into prefix and remainder spans with adjusted highlight offsets", () => {
    const handle = createCommandRow(
      {
        item: item({ indices: [0, 1, 7, 8] }),
        index: 0,
        optionId: "cmd-row",
        selected: false,
        select: vi.fn(),
      },
      { onSelect: vi.fn() },
    );
    cleanups.push(() => handle.destroy?.());
    const row = handle.element;
    expect(row.textContent).toContain("Theme: Dark mode");
    const hits = [...row.querySelectorAll(".sat-match")].map(
      (hit) => hit.textContent,
    );
    expect(hits).toEqual(["Th", "Da"]);
  });

  it("shows the effective shortcut and marks pinned rows", () => {
    const handle = createCommandRow(
      {
        item: item({
          name: "Editor: Save",
          shortcut: "Ctrl+S, Alt+S",
          isPinned: true,
        }),
        index: 0,
        optionId: "cmd-row",
        selected: true,
        select: vi.fn(),
      },
      { onSelect: vi.fn() },
    );
    cleanups.push(() => handle.destroy?.());
    const row = handle.element;
    expect(row.getAttribute("data-pinned")).toBe("true");
    expect(row.textContent).toContain("Ctrl+S, Alt+S");
    expect(row.querySelector('[aria-label="Pinned"]')).not.toBeNull();
  });
});

describe("CommandPalette agent surface", () => {
  it("publishes its combobox and options through the agent snapshot", async () => {
    const surface = createCommandPaletteSurface({
      open: true,
      query: "",
      onOpenChange: vi.fn(),
      onQueryChange: vi.fn(),
      items: [
        item({ id: "test:theme", name: "Theme: Dark mode", shortcut: "Ctrl+T" }),
        item({ id: "test:save", name: "Editor: Save", isPinned: true }),
      ],
      selectedIndex: 0,
      onSelect: vi.fn(),
      onTogglePin: vi.fn(),
    });
    cleanups.push(() => surface.destroy());

    const snapshot = agent.snapshot().filter((component) => !component.offPage);
    const input = snapshot.find((component) => component.component === "input");
    expect(input?.label).toBe("Type a command");
    expect(
      document.querySelector('[role="listbox"]')?.getAttribute("aria-label"),
    ).toBe("Commands");
    expect(document.querySelectorAll('[role="option"]').length).toBe(2);
  });
});
