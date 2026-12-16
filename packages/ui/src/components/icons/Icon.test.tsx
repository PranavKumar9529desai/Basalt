import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { findDuplicateIconAliases, ICON_ALIASES, resolveIcon } from "./index";
import { Icon } from "./Icon";

describe("public icon resolver", () => {
  it("resolves canonical names, documented aliases and custom primitives to the same component", () => {
    const pairs = [
      ["close", "IconX"],
      ["file-plus", "IconFilePlus"],
      ["quick-open", "IconFileSearch"],
      ["tab-1", "IconNumber1"],
    ] as const;
    for (const [canonical, alias] of pairs) {
      const component = resolveIcon(canonical);
      expect(component, `${canonical} did not resolve`).toBeDefined();
      expect(resolveIcon(alias), `${alias} did not share ${canonical}`).toBe(component);
      const html = renderToStaticMarkup(createElement(component!, { size: 16 }));
      expect(html.startsWith("<svg")).toBe(true);
    }
  });

  it("resolves Obsidian-only glyph names used by view descriptors", () => {
    for (const name of ["files", "links-coming-in", "links-going-out", "tags", "layout-dashboard"]) {
      const component = resolveIcon(name);
      expect(component, `${name} did not resolve`).toBeDefined();
      const html = renderToStaticMarkup(createElement(component!, { size: 16 }));
      expect(html.startsWith("<svg"), `${name} rendered ${html}`).toBe(true);
      expect(html.length, `${name} rendered empty markup`).toBeGreaterThan(40);
    }
  });

  it("returns no component for an unknown name without throwing", () => {
    expect(resolveIcon("not-a-real-glyph")).toBeUndefined();
    expect(() =>
      renderToStaticMarkup(createElement(Icon, { name: "not-a-real-glyph" as never })),
    ).not.toThrow();
  });

  it("gives a documented alias precedence over a look-alike name", () => {
    expect(resolveIcon("IconCalendarMonth")).toBe(resolveIcon("calendar"));
    expect(resolveIcon("IconCalendarMonthExtra")).toBeUndefined();
  });

  it("reports a repeated alias instead of letting one entry overwrite another", () => {
    expect(
      findDuplicateIconAliases([
        ["IconX", "close"],
        ["IconX", "trash"],
        ["IconPlus", "plus"],
      ]),
    ).toEqual(["IconX"]);
    expect(findDuplicateIconAliases(ICON_ALIASES)).toEqual([]);
  });
});

describe("shared icon utility", () => {
  it("renders every legacy icon alias through a real glyph or custom icon", () => {
    for (const [legacy] of ICON_ALIASES) {
      const Component = resolveIcon(legacy);
      expect(Component, `${legacy} does not resolve`).toBeDefined();
      const html = Component
        ? renderToStaticMarkup(createElement(Component, { size: 16 }))
        : "";
      expect(html.startsWith("<svg"), `${legacy} rendered ${html}`).toBe(true);
      expect(html.length, `${legacy} rendered empty markup`).toBeGreaterThan(40);
    }
  });

  it("renders distinct markup for the close family", () => {
    const names = ["close", "close-tab", "close-others", "close-right", "close-pane"] as const;
    const markup = names.map((name) =>
      renderToStaticMarkup(createElement(Icon, { name, size: 16 })),
    );
    for (const html of markup) {
      expect(html.startsWith("<svg")).toBe(true);
      expect(html.length).toBeGreaterThan(40);
    }
    expect(new Set(markup).size).toBe(names.length);
  });
});
