// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BaseColumn } from "../../types";
import { mountDatePresetPopover } from "./datePresetPopover";
import { mountPropertyCellEditor } from "./propertyCellEditors";
import { mountPropertySelectEditor } from "./propertySelectEditor";

const DUE_COLUMN: BaseColumn = {
  id: "due",
  name: "Due",
  kind: "date",
  editable: true,
};

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("property cell editors", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("styles date presets with canonical tokens and commits once on outside press", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const onMutate = vi.fn();
    const onCancelEdit = vi.fn();
    const editor = mountPropertyCellEditor({
      value: { type: "date", value: "2026-12-27" },
      column: DUE_COLUMN,
      propType: "date",
      onMutate,
      onCancelEdit,
    });
    container.appendChild(editor.element);
    await flushMicrotasks();

    const presetContent = document.body.querySelector<HTMLElement>(
      "[data-bases-date-presets]",
    )!;
    expect(presetContent).not.toBeNull();
    expect(presetContent.className).not.toContain("rounded-[10px]");
    const today = [...presetContent.querySelectorAll("button")].find(
      (button) => button.textContent === "Today",
    )!;
    expect(today.className).toContain("sat-type-compact");
    expect(today.className).toContain("--sat-wash-hover");
    expect(today.className).toContain("--sat-radius");
    expect(
      [...presetContent.children].some(
        (child) => child.getAttribute("aria-hidden") === "true",
      ),
    ).toBe(true);

    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(onMutate).toHaveBeenCalledTimes(1);
    expect(onMutate).toHaveBeenCalledWith({
      op: "set",
      value: { type: "date", value: "2026-12-27" },
    });
    expect(onCancelEdit).toHaveBeenCalledTimes(1);
    editor.destroy();
  });

  it("cancels on Escape without a blur commit and picks a preset once", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const onMutate = vi.fn();
    const editor = mountPropertyCellEditor({
      value: { type: "date", value: "2026-12-27" },
      column: DUE_COLUMN,
      propType: "date",
      onMutate,
    });
    container.appendChild(editor.element);
    await flushMicrotasks();
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Edit Due"]',
    )!;
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    input.dispatchEvent(new FocusEvent("blur"));
    expect(onMutate).not.toHaveBeenCalled();
    editor.destroy();

    const container2 = document.createElement("div");
    document.body.appendChild(container2);
    const onMutate2 = vi.fn();
    const editor2 = mountPropertyCellEditor({
      value: { type: "date", value: "2026-12-27" },
      column: DUE_COLUMN,
      propType: "date",
      onMutate: onMutate2,
    });
    container2.appendChild(editor2.element);
    await flushMicrotasks();
    const tomorrow = [...document.body.querySelectorAll("button")].find(
      (button) => button.textContent === "Tomorrow",
    )!;
    tomorrow.click();
    expect(onMutate2).toHaveBeenCalledTimes(1);
    expect(onMutate2.mock.calls[0]?.[0].op).toBe("set");
    editor2.destroy();
  });

  it("guards scalar commit to once and threads the select portal container", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const onMutate = vi.fn();
    const editor = mountPropertyCellEditor({
      value: { type: "text", value: "todo" },
      column: { id: "status", name: "Status", kind: "text", editable: true },
      propType: "text",
      onMutate,
    });
    container.appendChild(editor.element);
    await flushMicrotasks();
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Edit Status"]',
    )!;
    input.value = "done";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(onMutate).toHaveBeenCalledTimes(1);
    editor.destroy();

    const portal = document.createElement("div");
    document.body.appendChild(portal);
    const selectEditor = mountPropertySelectEditor({
      value: { type: "text", value: "todo" },
      columnName: "Status",
      options: [
        { value: "todo", label: "todo" },
        { value: "done", label: "done" },
      ],
      container: portal,
      onCommit: vi.fn(),
      onCancel: vi.fn(),
    });
    expect(portal.querySelector('[role="listbox"]')).not.toBeNull();
    expect(portal.querySelector('[role="listbox"]')?.textContent).toContain("done");
    selectEditor.destroy();
  });

  it("exposes popover containment for the date preset popover", () => {
    const anchor = document.createElement("input");
    document.body.appendChild(anchor);
    const popover = mountDatePresetPopover({
      anchor,
      open: true,
      columnName: "Due",
      onPick: vi.fn(),
    });
    document.body.appendChild(popover.element);
    expect(popover.contains(anchor)).toBe(true);
    const content = document.body.querySelector("[data-bases-date-presets]");
    expect(popover.contains(content)).toBe(true);
    popover.destroy();
  });
});
