import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createIconSvg } from "./dom";
import { Icon, resolveIcon, resolveIconName } from "./Icon";
import {
  COMMAND_ICON_GLYPHS,
  GLYPHS,
  ICON_ALIASES,
  OBSIDIAN_GLYPHS,
} from "./glyphs";
import {
  CUSTOM_ICON_ALIASES,
  STATIC_CUSTOM_ICONS,
} from "./customIcons";

const allNames = (() => {
  const names = new Set<string>([
    ...Object.keys(GLYPHS),
    ...Object.keys(OBSIDIAN_GLYPHS),
    ...Object.keys(COMMAND_ICON_GLYPHS),
    ...Object.keys(STATIC_CUSTOM_ICONS),
    ...Object.keys(CUSTOM_ICON_ALIASES),
    ...ICON_ALIASES.flatMap(([alias, target]) => [alias, target]),
  ]);
  for (let number = 1; number <= 9; number += 1) names.add(`tab-${number}`);
  return [...names];
})();

function normalizedSvg(svg: Element): unknown {
  const attrs = [...svg.attributes]
    .filter((attr) => attr.name !== "xmlns")
    .map((attr) => [attr.name, attr.value])
    .sort(([a], [b]) => a.localeCompare(b));
  return {
    tag: svg.tagName.toLowerCase(),
    attrs,
    children: [...svg.childNodes].map((node) =>
      node.nodeType === Node.TEXT_NODE
        ? { text: node.textContent }
        : normalizedSvg(node as Element),
    ),
  };
}

function reactSvg(name: string): Element | null {
  const html = renderToStaticMarkup(createElement(Icon, { name: name as never }));
  const host = document.createElement("div");
  host.innerHTML = html;
  return host.querySelector("svg");
}

describe("framework-free icon adapter", () => {
  it("renders canonical, aliased, custom and Obsidian glyph names", () => {
    const canonical = createIconSvg("folder", {
      size: 18,
      stroke: 1.5,
      className: "icon-folder",
      fill: "currentColor",
      ariaLabel: "Folder",
    });
    expect(canonical).not.toBeNull();
    expect(canonical?.getAttribute("width")).toBe("18");
    expect(canonical?.getAttribute("stroke-width")).toBe("1.5");
    expect(canonical?.getAttribute("class")).toBe("icon-folder");
    expect(canonical?.getAttribute("fill")).toBe("currentColor");
    expect(canonical?.getAttribute("aria-label")).toBe("Folder");

    expect(createIconSvg("IconFolder")?.innerHTML).toBe(
      createIconSvg("folder")?.innerHTML,
    );
    expect(createIconSvg("file-pdf")?.innerHTML).not.toBe(
      createIconSvg("file-word")?.innerHTML,
    );
    expect(createIconSvg("files")?.children.length).toBeGreaterThan(0);
  });

  it("renders fill-only icons without stroke attributes", () => {
    const clear = createIconSvg("input-clear");
    expect(clear?.getAttribute("viewBox")).toBe("0 0 12 12");
    expect(clear?.getAttribute("fill")).toBe("currentColor");
    expect(clear?.hasAttribute("stroke")).toBe(false);
  });

  it("render-parity: every registered name produces the same geometry in React and DOM", () => {
    for (const name of allNames) {
      const dom = createIconSvg(name, { size: 16, stroke: 1.75 });
      const react = reactSvg(name);
      expect(dom, `${name} did not render in DOM`).not.toBeNull();
      expect(react, `${name} did not render in React`).not.toBeNull();
      expect(resolveIcon(name), `${name} did not resolve`).toBeDefined();
      expect(resolveIconName(name), `${name} had no canonical name`).toBeDefined();
      expect(normalizedSvg(dom!), name).toEqual(normalizedSvg(react!));
    }
  });

  it("degrades unknown names to null without throwing", () => {
    expect(createIconSvg("not-a-real-glyph")).toBeNull();
    expect(createIconSvg(undefined)).toBeNull();
    expect(resolveIcon("not-a-real-glyph")).toBeUndefined();
  });
});
