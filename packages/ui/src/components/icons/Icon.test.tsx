import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LEGACY_ICON_ALIASES, resolveIcon } from "./index";
import { Icon } from "./Icon";

describe("shared icon utility", () => {
  it("renders every legacy icon alias through a real glyph or custom icon", () => {
    for (const legacy of Object.keys(LEGACY_ICON_ALIASES)) {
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
