import { describe, expect, it } from "vitest";
import type { EditorView } from "@codemirror/view";
import type { BlockUi } from "../../src/block-widgets/contract";
import { mountFrontmatter } from "../../src/frontmatter/widget";

function ui(): BlockUi<unknown> {
  return { view: {} as EditorView } as unknown as BlockUi<unknown>;
}

const model = { entries: [], diagnostics: [], blockSpan: null };

describe("frontmatter panel collapse state", () => {
  it("mounts collapsed and reports the next state on click", () => {
    const changes: boolean[] = [];
    const el = mountFrontmatter(
      model,
      { isCollapsed: () => true, setCollapsed: (value) => changes.push(value) },
      ui(),
    );
    const header = el.querySelector<HTMLElement>(
      ".cm-frontmatter-properties-header",
    )!;

    expect(el.classList.contains("is-collapsed")).toBe(true);
    expect(header.getAttribute("aria-expanded")).toBe("false");

    header.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(el.classList.contains("is-collapsed")).toBe(false);
    expect(header.getAttribute("aria-expanded")).toBe("true");
    expect(changes).toEqual([false]);
  });

  it("toggles from the keyboard without activating a nested control", () => {
    const changes: boolean[] = [];
    const el = mountFrontmatter(
      model,
      { setCollapsed: (value) => changes.push(value) },
      ui(),
    );
    const header = el.querySelector<HTMLElement>(
      ".cm-frontmatter-properties-header",
    )!;

    header.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(el.classList.contains("is-collapsed")).toBe(true);
    expect(changes).toEqual([true]);
  });
});
