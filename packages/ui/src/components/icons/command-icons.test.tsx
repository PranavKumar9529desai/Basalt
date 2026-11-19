import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LEGACY_COMMAND_ICON_ALIASES, resolveCommandIcon } from "./index";
import { CommandIcon } from "./command-icons";

describe("command glyph registry", () => {
  it("renders every legacy icon alias through a real glyph or custom icon", () => {
    for (const legacy of Object.keys(LEGACY_COMMAND_ICON_ALIASES)) {
      const Component = resolveCommandIcon(legacy);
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
      renderToStaticMarkup(createElement(CommandIcon, { name, size: 16 })),
    );
    for (const html of markup) {
      expect(html.startsWith("<svg")).toBe(true);
      expect(html.length).toBeGreaterThan(40);
    }
    expect(new Set(markup).size).toBe(names.length);
  });
});
