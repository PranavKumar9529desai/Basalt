import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createAgent } from "../ui/agent";
import { CommandItemRow } from "./CommandItemRow";
import { CommandPalette } from "./CommandPalette";
import type { CommandItemProps } from "./types";

const agent = createAgent({ allow: () => true });

let roots: Root[] = [];
let containers: HTMLElement[] = [];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

async function renderUi(ui: ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  containers.push(container);
  await act(async () => {
    root.render(ui);
  });
  return container;
}

afterEach(async () => {
  await act(async () => {
    for (const root of roots) root.unmount();
  });
  for (const container of containers) container.remove();
  roots = [];
  containers = [];
});

function item(overrides: Partial<CommandItemProps> = {}): CommandItemProps {
  return {
    id: "test:cmd",
    name: "Theme: Dark mode",
    ...overrides,
  };
}

describe("CommandItemRow", () => {
  it("splits the first ': ' into prefix and remainder spans with adjusted highlight offsets", async () => {
    const container = await renderUi(
      <CommandItemRow
        command={item({ indices: [0, 1, 7, 8] })}
        isSelected={false}
        optionId="cmd-row"
        onSelect={vi.fn()}
      />,
    );
    const row = container.querySelector('[role="option"]');
    expect(row?.textContent).toContain("Theme: Dark mode");
    const hits = [...(row?.querySelectorAll(".sat-match") ?? [])].map(
      (hit) => hit.textContent,
    );
    expect(hits).toEqual(["Th", "Da"]);
  });

  it("shows the effective shortcut and marks pinned rows", async () => {
    const container = await renderUi(
      <CommandItemRow
        command={item({
          name: "Editor: Save",
          shortcut: "Ctrl+S, Alt+S",
          isPinned: true,
        })}
        isSelected
        optionId="cmd-row"
        onSelect={vi.fn()}
      />,
    );
    const row = container.querySelector('[role="option"]');
    expect(row?.getAttribute("data-pinned")).toBe("true");
    expect(row?.textContent).toContain("Ctrl+S, Alt+S");
    expect(row?.querySelector('[aria-label="Pinned"]')).not.toBeNull();
  });
});

describe("CommandPalette agent surface", () => {
  it("publishes its combobox and options through the agent snapshot", async () => {
    const container = await renderUi(
      <CommandPalette
        open
        onOpenChange={vi.fn()}
        query=""
        onQueryChange={vi.fn()}
        items={[
          item({ id: "test:theme", name: "Theme: Dark mode", shortcut: "Ctrl+T" }),
          item({ id: "test:save", name: "Editor: Save", isPinned: true }),
        ]}
        selectedIndex={0}
        onSelect={vi.fn()}
        onTogglePin={vi.fn()}
      />,
    );

    const snapshot = agent.snapshot().filter((component) => !component.offPage);
    const input = snapshot.find((component) => component.component === "input");
    expect(input?.label).toBe("Type a command");
    expect(container.querySelector('[role="listbox"]')?.getAttribute("aria-label")).toBe(
      "Commands",
    );
    expect(container.querySelectorAll('[role="option"]').length).toBe(2);
  });
});
