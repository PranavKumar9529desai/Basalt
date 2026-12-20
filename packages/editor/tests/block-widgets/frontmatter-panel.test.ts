import { describe, expect, it, vi } from "vitest";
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

describe("frontmatter tag suggestions", () => {
  it("promotes suggestions to a top-layer popover anchored to the list", async () => {
    const el = mountFrontmatter(
      {
        entries: [
          {
            key: "tags",
            value: { type: "list", items: [{ type: "text", value: "basalt" }] },
            keySpan: { start: 0, end: 0 },
            valueSpan: { start: 0, end: 0 },
          },
        ],
        diagnostics: [],
        blockSpan: null,
      },
      { fetch: { onFetchTags: async () => ["alpha", "beta"] } },
      ui(),
    );
    document.body.append(el);
    try {
      const add = el.querySelector<HTMLInputElement>(".cm-fm-list-add")!;
      const wrap = el.querySelector<HTMLElement>(".cm-fm-list")!;
      const suggestions =
        el.querySelector<HTMLElement>(".cm-fm-suggestions")!;
      const show = vi.fn();
      const hide = vi.fn();
      Object.defineProperty(suggestions, "showPopover", {
        value: show,
        configurable: true,
      });
      Object.defineProperty(suggestions, "hidePopover", {
        value: hide,
        configurable: true,
      });

      expect(suggestions.getAttribute("popover")).toBe("manual");
      expect(wrap.style.getPropertyValue("anchor-name")).toMatch(
        /^--cm-fm-suggestions-\d+$/,
      );
      expect(suggestions.style.getPropertyValue("position-anchor")).toBe(
        wrap.style.getPropertyValue("anchor-name"),
      );
      expect(suggestions.hidden).toBe(true);

      add.dispatchEvent(new FocusEvent("focus"));
      await vi.waitFor(() => expect(show).toHaveBeenCalledOnce());
      expect(suggestions.hidden).toBe(false);
      expect(
        [...suggestions.querySelectorAll(".cm-fm-suggestion")].map(
          (option) => option.textContent,
        ),
      ).toEqual(["alpha", "beta"]);

      suggestions.querySelector<HTMLButtonElement>(".cm-fm-suggestion")!.click();
      expect(hide).toHaveBeenCalledOnce();
      expect(suggestions.hidden).toBe(true);
    } finally {
      el.remove();
    }
  });
});
