// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mountFloatingListbox } from "./floatingListbox";
import { mountPropertySuggestionInput } from "./propertySuggestionInput";
import { mountPropertyTagEditor } from "./propertyTagEditor";

describe("floating listbox", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("portals to body, clamps to the viewport, handles keyboard, and dismisses on outside press", () => {
    const anchor = document.createElement("div");
    anchor.getBoundingClientRect = () =>
      ({
        width: 120,
        height: 24,
        left: 1000,
        top: 700,
        right: 1120,
        bottom: 724,
        x: 1000,
        y: 700,
        toJSON: () => ({}),
      }) as DOMRect;
    const ariaTarget = document.createElement("input");
    document.body.append(anchor, ariaTarget);
    const onPick = vi.fn();
    const handle = mountFloatingListbox({
      anchor,
      ariaLabel: "Suggestions",
      ariaTarget,
      onPick,
    });
    handle.setOptions([
      { value: "one", label: "One" },
      { value: "two", label: "Two" },
    ]);
    handle.setOpen(true);
    expect(handle.element.parentElement).toBe(document.body);
    expect(handle.element.style.position).toBe("fixed");
    expect(Number.parseInt(handle.element.style.left, 10)).toBeLessThanOrEqual(
      1024 - 160 - 8,
    );
    expect(handle.element.style.top).toBe("auto");
    expect(ariaTarget.getAttribute("aria-expanded")).toBe("true");

    const onEnter = vi.fn();
    const onEscape = vi.fn();
    const down = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true });
    expect(handle.handleKeyDown(down, { onEnter, onEscape })).toBe(true);
    expect(
      handle.element
        .querySelector('[aria-selected="true"]')
        ?.textContent,
    ).toBe("One");
    const up = new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true });
    handle.handleKeyDown(up, { onEnter, onEscape });
    expect(handle.element.querySelector('[aria-selected="true"]')?.textContent).toBe("Two");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    handle.handleKeyDown(enter, { onEnter, onEscape });
    expect(onEnter).toHaveBeenCalledWith({ value: "two", label: "Two" });

    const option = handle.element.querySelector<HTMLButtonElement>('[role="option"]')!;
    option.click();
    expect(onPick).toHaveBeenCalledWith({ value: "one", label: "One" }, 0);

    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    handle.handleKeyDown(escape, { onEnter, onEscape });
    expect(onEscape).toHaveBeenCalledWith(true);
    expect(ariaTarget.getAttribute("aria-expanded")).toBe("false");

    handle.setOpen(true);
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(handle.isOpen()).toBe(false);

    handle.destroy();
    expect(handle.element.isConnected).toBe(false);
  });

  it("replaces option handlers across re-renders and cancels suggestion edits without blur commit", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const onCommit = vi.fn();
    const onEscape = vi.fn();
    const suggestion = mountPropertySuggestionInput({
      value: "",
      options: [
        { value: "alpha", label: "Alpha" },
        { value: "beta", label: "Beta" },
      ],
      ariaLabel: "Edit Status",
      onChange: vi.fn(),
      onCommit,
      onEscape,
    });
    container.appendChild(suggestion.element);
    suggestion.focus();
    const input = suggestion.inputEl;
    input.value = "a";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const listboxes = document.body.querySelectorAll('[role="listbox"]');
    expect(listboxes).toHaveLength(1);
    expect(suggestion.element.contains(listboxes[0]!)).toBe(false);
    const firstOption = listboxes[0]!.querySelector<HTMLButtonElement>('[role="option"]')!;
    input.value = "al";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const nextOption = document.body.querySelector<HTMLButtonElement>('[role="listbox"] [role="option"]')!;
    expect(nextOption).not.toBe(firstOption);

    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(onEscape).toHaveBeenCalledTimes(1);
    input.dispatchEvent(new FocusEvent("blur"));
    expect(onCommit).not.toHaveBeenCalled();
    suggestion.destroy();
  });

  it("portals tag suggestions and restores input focus after chip removal", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const onFinish = vi.fn();
    const remove = vi.fn();
    const editor = mountPropertyTagEditor({
      ariaLabel: "Add to Tags",
      items: ["work"],
      valueOptions: { editorKind: "list", freeText: true, values: [] },
      isTagColumn: true,
      onAdd: vi.fn(),
      onRemove: remove,
      onFinish,
    });
    container.appendChild(editor.element);
    editor.focus();
    const listbox = document.body.querySelector<HTMLElement>('[role="listbox"]')!;
    expect(listbox).not.toBeNull();
    expect(editor.element.contains(listbox)).toBe(false);
    expect(listbox.parentElement).toBe(document.body);

    const chipButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove work"]',
    )!;
    chipButton.focus();
    chipButton.click();
    expect(remove).toHaveBeenCalledWith("work");
    expect(document.activeElement).toBe(editor.inputEl);
    expect(onFinish).not.toHaveBeenCalled();
    editor.destroy();
  });
});
