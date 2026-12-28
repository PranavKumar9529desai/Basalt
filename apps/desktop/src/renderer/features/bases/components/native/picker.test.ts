// @vitest-environment jsdom
/**
 * Shared native picker behavior: mounting with zero options hides the search
 * row, later `update()` calls populate the list/search/create paths, and
 * `destroy()` tears everything down.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mountNativePicker, type NativePickerOption } from "./picker";

describe("mountNativePicker", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("mounts empty then populates, filters, selects, creates, and cleans up", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const onCreate = vi.fn();
    const handle = mountNativePicker({ options: [] });
    document.body.appendChild(handle.element);

    const searchWrap = handle.element.firstElementChild as HTMLElement;
    expect(searchWrap.hidden).toBe(true);
    expect(handle.inputEl).not.toBeNull();
    expect(handle.element.textContent).toContain("No matching items");

    const options: NativePickerOption[] = [
      { id: "file.file", label: "File", keywords: "file.file" },
      { id: "status", label: "Status", keywords: "status" },
    ];
    handle.update({
      options,
      onSelect,
      onClose,
      onCreate,
      searchPlaceholder: "Search properties…",
      searchLabel: "Search base properties",
    });
    expect(searchWrap.hidden).toBe(false);
    expect(handle.inputEl?.getAttribute("aria-label")).toBe(
      "Search base properties",
    );
    expect(handle.inputEl?.getAttribute("placeholder")).toBe(
      "Search properties…",
    );

    const labels = () =>
      [...handle.element.querySelectorAll('[role="option"]')].map((row) =>
        row.textContent?.trim(),
      );
    expect(labels()).toEqual(["File", "Status"]);

    // Selecting an option invokes the callback and closes by default.
    const status = [...handle.element.querySelectorAll<HTMLButtonElement>(
      '[role="option"]',
    )].find((row) => row.textContent?.trim() === "Status")!;
    status.click();
    expect(onSelect).toHaveBeenCalledWith(options[1]);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Filtering narrows both the active and inactive lists.
    const input = handle.inputEl!;
    input.value = "fil";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(labels()).toEqual(["File"]);

    // A miss offers create-on-search when a creator is provided.
    input.value = "owner";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const create = [...handle.element.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === 'Add "owner"',
    ) as HTMLButtonElement | undefined;
    expect(create).toBeDefined();
    create!.click();
    expect(onCreate).toHaveBeenCalledWith("owner");

    // Updating back to zero options hides the search row again.
    handle.update({ options: [] });
    expect(searchWrap.hidden).toBe(true);
    expect(handle.element.textContent).toContain("No matching items");

    handle.destroy();
    expect(handle.element.isConnected).toBe(false);
  });
});
