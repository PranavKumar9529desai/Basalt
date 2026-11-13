import { describe, expect, it } from "vitest";
import { renderInlineText } from "../../src/markdown";

/** Render one cell fragment and expose its DOM. */
function render(markdown: string): HTMLElement {
  const host = document.createElement("div");
  host.appendChild(renderInlineText(markdown));
  return host;
}

describe("static inline renderer", () => {
  it("keeps the subpath in a wikilink's click payload", () => {
    const sameNote = render("[[#Section]]").querySelector(".cm-table-link");
    expect(sameNote?.getAttribute("data-name")).toBe("#Section");
    expect(sameNote?.textContent).toBe("#Section");

    const crossNote = render("[[Note#Section|alias]]").querySelector(
      ".cm-table-link",
    );
    expect(crossNote?.getAttribute("data-name")).toBe("Note#Section");
    expect(crossNote?.textContent).toBe("alias");
  });

  it("keeps URLs with parentheses and renders styled labels", () => {
    const anchor = render(
      "[**Rust**](https://en.wikipedia.org/wiki/Rust_(programming_language))",
    ).querySelector("a.cm-link");
    expect(anchor?.getAttribute("href")).toBe(
      "https://en.wikipedia.org/wiki/Rust_(programming_language)",
    );
    expect(anchor?.querySelector("strong")?.textContent).toBe("Rust");
  });

  it("falls back to literal source for a multi-block cell", () => {
    const host = render("first\n\nsecond");
    expect(host.textContent).toBe("first\n\nsecond");
    expect(host.querySelector("*")).toBeNull();
  });
});
