// @vitest-environment jsdom
/**
 * Proof-slice agent & behavioral verification for native FilterBuilderPopover
 * (T38 / #637): agent open/close, structured rule creation, focus preservation
 * while typing, debounced patch commit, Escape dismissal, and clean disposal.
 */
import { createAgent } from "@workspace/ui/components/ui/agent";
import { signal } from "@workspace/utils/pure";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BaseResult, ExtendedBaseConfigPatch } from "../../types";
import { mountFilterBuilderPopover } from "./filterBuilder";

const { suggestionsMock } = vi.hoisted(() => ({
  suggestionsMock: vi.fn<
    (...args: unknown[]) => Promise<
      Array<{ value: string; label: string; icon?: "folder" }>
    >
  >(async () => []),
}));

vi.mock("../../lib/filterSuggestions", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../lib/filterSuggestions")>();
  return {
    ...original,
    getFilterValueSuggestions: (
      ...args: Parameters<typeof original.getFilterValueSuggestions>
    ) => suggestionsMock(...args),
  };
});

const BASE_RESULT: BaseResult = {
  view: "Table",
  view_type: "table",
  view_data: {},
  source: "files",
  identity_property: "file.name",
  base_backlinks: 0,
  available: 0,
  page: 0,
  page_size: 100,
  has_more: false,
  views: ["Table"],
  columns: [
    { id: "file.name", name: "Name", kind: "text", editable: false },
    { id: "status", name: "Status", kind: "text", editable: true },
  ],
  properties: [
    {
      id: "file.name",
      label: "Name",
      kind: "text",
      group: "file",
      icon: "file-text",
      editable: false,
      identity: true,
      origin: "builtin",
    },
    {
      id: "status",
      label: "Status",
      kind: "text",
      group: "frontmatter",
      icon: "tag",
      editable: true,
      identity: false,
      origin: "frontmatter",
    },
  ],
  rows: [],
  total: 0,
  shown: 0,
  truncated: false,
  errors: [],
  groups: [],
  summaries: {},
  view_state: { filters: null, sort: [], group_by: null, order: [], limit: 100 },
  global_filters: null,
};

describe("native FilterBuilderPopover proof slice", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.useRealTimers();
    suggestionsMock.mockReset();
    suggestionsMock.mockResolvedValue([]);
  });

  it("opens via agent, adds a rule, preserves focus during debounced typing, commits patch, and disposes", async () => {
    const agent = createAgent({ allow: () => true });
    const container = document.createElement("div");
    document.body.appendChild(container);

    const resultSig = signal<BaseResult | null>(BASE_RESULT);
    const patches: ExtendedBaseConfigPatch[] = [];
    const onNotice = vi.fn();

    const handle = mountFilterBuilderPopover({
      result: resultSig,
      patch: async (change) => {
        patches.push(change);
      },
      onNotice,
      container,
    });
    container.appendChild(handle.element);
    await Promise.resolve();

    const triggerEntry = agent
      .snapshot()
      .find((item) => item.component === "popover");
    expect(triggerEntry).toBeDefined();

    const openRes = await agent.act({
      steps: [{ ref: triggerEntry!.ref, action: "setOpen", args: [true] }],
    });
    expect(openRes.ok).toBe(true);
    expect(container.textContent).toContain("This view");

    vi.useFakeTimers();

    // Add a structured filter rule.
    const addBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.includes("Add filter") && !b.textContent?.includes("group"),
    )!;
    addBtn.click();
    expect(patches).toHaveLength(1);
    expect(container.querySelectorAll("[data-filter-rule-id]")).toHaveLength(1);

    // Focus value input and type — focus stays intact and patch debounces.
    const valueInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="Filter value"]',
    )!;
    valueInput.focus();
    expect(document.activeElement).toBe(valueInput);
    valueInput.value = "done";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.activeElement).toBe(valueInput);
    expect(patches).toHaveLength(1);

    vi.advanceTimersByTime(210);
    expect(patches).toHaveLength(2);
    expect(document.activeElement).toBe(valueInput);

    vi.useRealTimers();

    // Escape closes popover cleanly.
    const popoverContent = container.querySelector<HTMLElement>(
      '[data-slot="popover-content"]',
    )!;
    popoverContent.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await Promise.resolve();
    expect(container.querySelector("[data-filter-rule-id]")).toBeNull();

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("renders suggestions, picks one into the rule, and commits free text on Enter", async () => {
    suggestionsMock.mockResolvedValue([{ value: "area", label: "Area", icon: "folder" }]);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const patches: ExtendedBaseConfigPatch[] = [];
    const handle = mountFilterBuilderPopover({
      result: signal<BaseResult | null>(BASE_RESULT),
      patch: async (change) => {
        patches.push(change);
      },
      onNotice: vi.fn(),
      container,
      defaultOpen: true,
    });
    container.appendChild(handle.element);
    await Promise.resolve();

    const addBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.includes("Add filter") && !b.textContent?.includes("group"),
    )!;
    addBtn.click();
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Filter value"]',
    )!;
    input.focus();
    await vi.waitFor(() => {
      expect(
        document.body.querySelector('[role="option"]')?.textContent,
      ).toContain("Area");
    });
    document.body.querySelector<HTMLButtonElement>('[role="option"]')!.click();
    await Promise.resolve();
    expect(JSON.stringify(patches.at(-1)?.filters)).toContain("area");

    input.value = "custom";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(JSON.stringify(patches.at(-1)?.filters)).toContain("custom");

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("shows scope counts, marks invalid expressions without committing stale timers, and applies fixes", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const patches: ExtendedBaseConfigPatch[] = [];
    const handle = mountFilterBuilderPopover({
      result: signal<BaseResult | null>(BASE_RESULT),
      patch: async (change) => {
        patches.push(change);
      },
      onNotice: vi.fn(),
      container,
      defaultOpen: true,
    });
    container.appendChild(handle.element);
    await Promise.resolve();
    expect(container.textContent).toContain("This view (0)");
    expect(container.textContent).toContain("All views (0)");
    expect(container.textContent).not.toContain("No filters in this scope.");

    const addBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.includes("Add filter") && !b.textContent?.includes("group"),
    )!;
    addBtn.click();
    expect(container.querySelectorAll("[data-filter-rule-id]")).toHaveLength(1);
    expect(container.textContent).toContain("This view (1)");

    const toExpr = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle expression mode for filter 1"]',
    )!;
    toExpr.click();
    const expression = container.querySelector<HTMLInputElement>(
      'input[aria-label="Filter expression 1"]',
    )!;
    expect(expression).not.toBeNull();
    const before = patches.length;
    vi.useFakeTimers();
    expression.value = 'status == "done';
    expression.dispatchEvent(new Event("input", { bubbles: true }));
    expect(container.querySelector('[data-filter-error]')?.textContent).toContain(
      "Unterminated",
    );
    vi.advanceTimersByTime(250);
    await Promise.resolve();
    expect(patches.length).toBe(before);
    expect(handle.element.getAttribute("aria-label")).toContain("invalid filter");

    expression.value = 'status == "done"';
    expression.dispatchEvent(new Event("input", { bubbles: true }));
    vi.advanceTimersByTime(250);
    await Promise.resolve();
    expect(patches.at(-1)?.filters).toEqual({ and: ['status == "done"'] });
    vi.useRealTimers();

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("opens the rule property picker and applies the clicked property", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const patches: ExtendedBaseConfigPatch[] = [];
    const handle = mountFilterBuilderPopover({
      result: signal<BaseResult | null>(BASE_RESULT),
      patch: async (change) => {
        patches.push(change);
      },
      onNotice: vi.fn(),
      defaultOpen: true,
    });
    container.appendChild(handle.element);
    await Promise.resolve();

    const parentContent = document.querySelector<HTMLElement>(
      '[data-slot="popover-content"]',
    )!;
    const addBtn = [...parentContent.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.includes("Add filter") && !b.textContent?.includes("group"),
    )!;
    addBtn.click();
    const propTrigger = parentContent.querySelector<HTMLButtonElement>(
      'button[aria-label="Filter property 1"]',
    )!;
    expect(propTrigger).not.toBeNull();
    propTrigger.click();
    await Promise.resolve();

    const option = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
      (b) => b.textContent?.trim() === "Status",
    )!;
    expect(option).toBeDefined();
    option.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }),
    );
    option.click();
    await Promise.resolve();
    expect(JSON.stringify(patches.at(-1)?.filters)).toContain("status");

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

});
