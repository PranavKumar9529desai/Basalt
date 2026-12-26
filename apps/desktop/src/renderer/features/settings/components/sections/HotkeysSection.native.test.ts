// @vitest-environment jsdom
import { createCommandService } from "@workspace/commands/pure";
import { createKeybindingService } from "@workspace/keybindings/pure";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mountHotkeysSection } from "./HotkeysSection.native";

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
});

afterEach(() => {
  document.body.innerHTML = "";
});

function createFixture() {
  const commands = createCommandService();
  commands.register({
    id: "test.bold",
    name: "Bold selected text",
    category: "Editor",
    available: () => true,
    action: () => {},
  });
  commands.register({
    id: "test.focus",
    name: "Focus editor",
    category: "View",
    available: () => true,
    action: () => {},
  });
  commands.register({
    id: "test.graph",
    name: "Open graph",
    category: "View",
    available: () => true,
    action: () => {},
  });
  const keymap = createKeybindingService({ commands });
  keymap.register({ key: "CmdOrCtrl+B", command: "test.bold" });
  keymap.register({ key: "CmdOrCtrl+E", command: "test.focus" });
  keymap.register({ key: "CmdOrCtrl+G", command: "test.graph" });
  return { commands, keymap };
}

function mountFixture(keymap: ReturnType<typeof createFixture>["keymap"]) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountHotkeysSection(container, { keymap });
  return { container, handle };
}

function findRow(
  container: HTMLElement,
  commandId: string,
): HTMLElement | undefined {
  const ids = Array.from(container.querySelectorAll("span"));
  const idEl = ids.find((span) => span.textContent === commandId);
  const row = idEl?.parentElement?.parentElement;
  return row instanceof HTMLElement ? row : undefined;
}

function findButton(
  row: HTMLElement,
  ariaLabel: string,
): HTMLButtonElement | undefined {
  return (
    Array.from(row.querySelectorAll("button")).find(
      (button) => button.getAttribute("aria-label") === ariaLabel,
    ) ?? undefined
  );
}

describe("native Hotkeys settings section", () => {
  it("lists commands, filters by command, and cleans up", () => {
    const { commands, keymap } = createFixture();
    const { container, handle } = mountFixture(keymap);
    try {
      expect(container.textContent).toContain("Bold selected text");
      expect(container.textContent).toContain("Focus editor");
      expect(container.textContent).toContain("Open graph");
      expect(findRow(container, "test.bold")?.textContent).toContain("B");

      const search = container.querySelector<HTMLInputElement>(
        'input[aria-label="Search commands or keybindings"]',
      )!;
      expect(search.placeholder).toBe("Search commands or keybindings...");

      search.value = "focus";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      expect(findRow(container, "test.focus")).toBeDefined();
      expect(findRow(container, "test.bold")).toBeUndefined();
      expect(findRow(container, "test.graph")).toBeUndefined();

      search.value = "";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      expect(findRow(container, "test.bold")).toBeDefined();
      expect(findRow(container, "test.focus")).toBeDefined();
      expect(findRow(container, "test.graph")).toBeDefined();
    } finally {
      handle.destroy();
      commands.dispose();
    }
    expect(container.children).toHaveLength(0);
  });

  it("records shortcuts, flags conflicts, and resets or unbinds them", () => {
    const { commands, keymap } = createFixture();
    const { container, handle } = mountFixture(keymap);
    try {
      const boldRow = () => findRow(container, "test.bold")!;
      const customizeBold = () =>
        findButton(boldRow(), "Customize Bold selected text keybinding")!;

      customizeBold().click();
      expect(boldRow().textContent).toContain(
        "Press desired shortcut… (Esc to cancel)",
      );
      expect(customizeBold().hidden).toBe(true);

      // Escape cancels recording without changing the binding.
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(keymap.hasCustomBinding("test.bold")).toBe(false);
      expect(customizeBold().hidden).toBe(false);

      // Assigning an existing shortcut records the custom key and flags the
      // conflicting command by name.
      customizeBold().click();
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "e",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(keymap.bindingForCommand("test.bold")?.key).toBe("CmdOrCtrl+E");
      expect(container.textContent).toContain("conflicts with Focus editor");
      expect(findButton(boldRow(), "Reset Bold selected text keybinding")).toBeDefined();
      expect(findButton(boldRow(), "Unbind Bold selected text")).toBeDefined();
      expect(boldRow().textContent).toContain("Replace");

      // Reset restores the default binding and hides deviation actions.
      findButton(boldRow(), "Reset Bold selected text keybinding")!.click();
      expect(keymap.bindingForCommand("test.bold")?.key).toBe("CmdOrCtrl+B");
      expect(keymap.hasCustomBinding("test.bold")).toBe(false);
      expect(container.textContent).toContain("Reset Bold selected text to its default.");
      expect(
        findButton(boldRow(), "Reset Bold selected text keybinding")!.hidden,
      ).toBe(true);

      // A fresh custom binding can then be unbound; the row shows Unassigned
      // and Reset restores the default again.
      customizeBold().click();
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "k",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(keymap.bindingForCommand("test.bold")?.key).toBe("CmdOrCtrl+K");
      findButton(boldRow(), "Unbind Bold selected text")!.click();
      expect(keymap.bindingForCommand("test.bold")).toBeUndefined();
      expect(boldRow().textContent).toContain("Unassigned");
      expect(container.textContent).toContain("Unbound Bold selected text.");
      findButton(boldRow(), "Reset Bold selected text keybinding")!.click();
      expect(keymap.bindingForCommand("test.bold")?.key).toBe("CmdOrCtrl+B");
    } finally {
      handle.destroy();
      commands.dispose();
    }
    expect(container.children).toHaveLength(0);
  });

  it("explains when no keybinding service is available", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountHotkeysSection(container, {});
    expect(container.textContent).toContain(
      "Hotkey customization is unavailable.",
    );
    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("isolates background shortcuts while recording and ignores prevented keys", () => {
    const { commands, keymap } = createFixture();
    const background = vi.fn();
    commands.register({
      id: "test.background",
      name: "Background command",
      category: "App",
      available: () => true,
      action: background,
    });
    keymap.register({ key: "CmdOrCtrl+P", command: "test.background" });
    const hostListener = (event: KeyboardEvent) => {
      keymap.handleKeydown(event);
    };
    let preventNext = false;
    const prevent = (event: Event) => {
      if (preventNext) event.preventDefault();
    };
    window.addEventListener("keydown", hostListener, true);
    window.addEventListener("keydown", prevent, true);
    const { container, handle } = mountFixture(keymap);
    try {
      const boldRow = () => findRow(container, "test.bold")!;
      const customizeBold = () =>
        findButton(boldRow(), "Customize Bold selected text keybinding")!;
      const replaceBold = () =>
        findButton(boldRow(), "Replace Bold selected text keybinding")!;
      const isRecordingBold = () =>
        Array.from(boldRow().querySelectorAll("span")).some(
          (span) =>
            span.textContent === "Press desired shortcut… (Esc to cancel)" &&
            !span.hidden,
        );

      customizeBold().click();
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "p",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(background).not.toHaveBeenCalled();
      expect(keymap.bindingForCommand("test.background")?.key).toBe(
        "CmdOrCtrl+P",
      );
      expect(keymap.bindingForCommand("test.bold")?.key).toBe("CmdOrCtrl+P");
      expect(replaceBold().hidden).toBe(false);

      // A key already consumed/prevented by another layer is not captured.
      replaceBold().click();
      expect(isRecordingBold()).toBe(true);
      preventNext = true;
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      preventNext = false;
      expect(isRecordingBold()).toBe(true);

      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(isRecordingBold()).toBe(false);
    } finally {
      window.removeEventListener("keydown", hostListener, true);
      window.removeEventListener("keydown", prevent, true);
      handle.destroy();
      commands.dispose();
    }
  });
});
