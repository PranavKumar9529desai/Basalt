import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "../ui/agent";
import {
  createPromptFooter,
  createPromptHeader,
  createPromptShell,
  type PromptHeaderOptions,
} from "../prompt";

const agent = createAgent({ allow: () => true });
const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    try {
      cleanup?.();
    } catch {
      // already removed by a destroyed parent shell
    }
  }
  document.body.innerHTML = "";
});

function mountHeader(options: PromptHeaderOptions = {}) {
  const header = createPromptHeader(options);
  document.body.appendChild(header.element);
  cleanups.push(() => header.destroy());
  return header;
}

function inputLabel(): string | undefined {
  const input = agent
    .snapshot()
    .filter((component) => !component.offPage)
    .find((component) => component.component === "input");
  expect(input).toBeDefined();
  return input?.label;
}

describe("PromptHeader agent naming", () => {
  it.each([
    ["Type a command...", "Type a command"],
    ["Open file\u2026", "Open file"],
    ["Insert template\u2026", "Insert template"],
    ["Search in vault\u2026", "Search in vault"],
  ])("derives the label %s -> %s with no caller naming props", (placeholder, expected) => {
    mountHeader({ placeholder });
    expect(inputLabel()).toBe(expected);
  });

  it("derives Search from the default placeholder", () => {
    mountHeader();
    expect(inputLabel()).toBe("Search");
  });

  it("ariaLabel prop beats the derived label and is agent-addressable", async () => {
    const onValueChange = vi.fn();
    const header = mountHeader({
      placeholder: "Search\u2026",
      ariaLabel: "Commands",
      value: "",
      onValueChange,
    });
    expect(inputLabel()).toBe("Commands");

    const result = await agent.act({
      steps: [{ ref: "Commands", action: "setValue", args: ["reload"] }],
    });
    expect(result.ok).toBe(true);
    expect(header.inputElement.value).toBe("reload");
  });

  it("inputProps aria-label beats the ariaLabel prop and derivation", () => {
    mountHeader({
      placeholder: "Search\u2026",
      ariaLabel: "Commands",
      inputProps: { "aria-label": "Explicit search" },
    });
    expect(inputLabel()).toBe("Explicit search");
    expect(
      document.querySelector('[role="combobox"], input')?.getAttribute("aria-label"),
    ).toBe("Explicit search");
  });

  it("aria-labelledby suppresses every emitted aria-label", () => {
    const heading = document.createElement("span");
    heading.id = "palette-search-heading";
    heading.textContent = "Vault search";
    document.body.appendChild(heading);
    const header = mountHeader({
      placeholder: "Search in vault\u2026",
      ariaLabel: "Commands",
      inputProps: { "aria-labelledby": "palette-search-heading" },
    });
    expect(header.inputElement.getAttribute("aria-label")).toBeNull();
    expect(header.inputElement.getAttribute("aria-labelledby")).toBe(
      "palette-search-heading",
    );
    expect(inputLabel()).not.toBe("Search in vault");
    expect(inputLabel()).not.toBe("Commands");
  });

  it("wires combobox/listbox ARIA and viewport-bounded shell chrome", () => {
    const shell = createPromptShell({ open: true, onOpenChange: () => {} });
    cleanups.push(() => shell.destroy());
    const header = createPromptHeader({
      placeholder: "Search files\u2026",
      listboxId: "shared-results",
      expanded: true,
      activeDescendant: "shared-results-item-1",
      onClear: () => {},
      onClose: () => {},
      value: "query",
      onValueChange: () => {},
    });
    const footer = createPromptFooter();
    shell.panel.append(header.element, footer.element);
    const input = header.inputElement;
    expect(input.getAttribute("aria-label")).toBe("Search files");
    expect(input.getAttribute("aria-controls")).toBe("shared-results");
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.getAttribute("aria-activedescendant")).toBe(
      "shared-results-item-1",
    );
    expect(input.getAttribute("aria-autocomplete")).toBe("list");

    const panel = document.querySelector<HTMLElement>("[data-palette]");
    expect(panel?.className).toContain("overflow-hidden");
    expect(panel?.className).toContain("top-[min(5rem,10vh)]");
    expect(panel?.className).toContain("max-h-[min(70vh,calc(100dvh-2rem))]");
    expect(panel?.className).toContain("max-w-[80vw]");
    const inner = panel?.querySelector<HTMLElement>(".flex.min-h-0");
    expect(inner?.className).toContain("flex-col");
    expect(inner?.className).toContain("min-h-0");
    expect(footer.element.className).toContain("flex-wrap");
    expect(footer.element.className).toContain("shrink-0");
  });

  it("focuses the prompt input on open and restores outside focus and text selection on close", async () => {
    const outside = document.createElement("input");
    outside.setAttribute("aria-label", "Outside");
    outside.value = "hello world";
    document.body.appendChild(outside);
    outside.focus();
    outside.setSelectionRange(2, 7);

    const shell = createPromptShell({ open: false, onOpenChange: () => {} });
    cleanups.push(() => shell.destroy());
    const header = createPromptHeader({
      placeholder: "Search\u2026",
      listboxId: "focus-results",
      expanded: false,
    });
    shell.panel.appendChild(header.element);
    shell.setOpen(true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(document.activeElement).toBe(header.inputElement);

    shell.setOpen(false);
    expect(document.activeElement).toBe(outside);
    expect(outside.selectionStart).toBe(2);
    expect(outside.selectionEnd).toBe(7);
  });

  it("dismisses on a genuine backdrop click but ignores a backdrop drag", async () => {
    const calls: boolean[] = [];
    const shell = createPromptShell({
      open: true,
      onOpenChange: (next) => {
        calls.push(next);
        if (!next) shell.setOpen(false);
      },
    });
    cleanups.push(() => shell.destroy());
    const header = createPromptHeader({
      placeholder: "Search\u2026",
      listboxId: "focus-results",
      expanded: false,
    });
    shell.panel.appendChild(header.element);
    const backdrop = document.querySelector<HTMLElement>(
      '[data-slot="dialog-backdrop"]',
    );
    expect(backdrop).toBeTruthy();

    const pointer = (target: EventTarget, type: string, x: number, y: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        button: 0,
      });
      target.dispatchEvent(event);
    };

    pointer(backdrop as HTMLElement, "pointerdown", 10, 10);
    pointer(window, "pointermove", 80, 10);
    pointer(backdrop as HTMLElement, "pointerup", 80, 10);
    expect(calls).toEqual([]);

    pointer(backdrop as HTMLElement, "pointerdown", 10, 10);
    pointer(backdrop as HTMLElement, "pointerup", 10, 10);
    expect(calls).toEqual([false]);
  });
});
