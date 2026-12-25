// @vitest-environment jsdom
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { mountSettingsSearch } from "./nativeSearch";

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("native Settings search", () => {
  it("is named for assistive tech and agents and reports typed and changed input", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const values: string[] = [];
    const handle = mountSettingsSearch(container, {
      value: "",
      onValueChange: (next) => values.push(next),
    });

    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search settings"]',
    );
    expect(input).not.toBeNull();
    expect(input!.placeholder).toBe("Search settings...");

    input!.value = "theme";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    input!.dispatchEvent(new Event("change", { bubbles: true }));
    expect(values).toEqual(["theme"]);

    const agent = createAgent({ allow: () => true });
    const entry = agent
      .snapshot()
      .find(
        (item) =>
          item.label === "Search settings" && item.component === "input",
      );
    expect(entry).toBeDefined();
    expect(entry!.value).toBe("theme");

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("keeps focus in the field on clear and filled Escape, and auto-focuses on mount", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const values: string[] = [];
    const handle = mountSettingsSearch(container, {
      value: "theme",
      autoFocus: true,
      clearLabel: "Clear settings search",
      onValueChange: (next) => values.push(next),
    });

    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search settings"]',
    )!;
    expect(document.activeElement).toBe(input);

    const clearBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear settings search"]',
    )!;
    expect(clearBtn.hidden).toBe(false);
    input.focus();
    clearBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    clearBtn.click();
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    expect(values.at(-1)).toBe("");
    expect(clearBtn.hidden).toBe(true);

    handle.setValue("font");
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    expect(values.at(-1)).toBe("");

    handle.destroy();
  });

  it("leaves empty-field Escape to the parent callback", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let escaped = 0;
    const handle = mountSettingsSearch(container, {
      value: "",
      onValueChange: () => {},
      onEscape: () => {
        escaped += 1;
      },
    });
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search settings"]',
    )!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    expect(escaped).toBe(1);
    handle.destroy();
  });
});
