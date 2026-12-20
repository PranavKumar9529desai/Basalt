import { createElement, forwardRef } from "react";
import { describe, expect, it } from "vitest";
import {
  createIconSvg,
  renderIconDescriptor,
  type IconDescriptor,
} from "./index";

describe("framework-free icon descriptors", () => {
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

  it("renders a DOM node descriptor by cloning it into the slot", () => {
    const node = document.createElement("span");
    node.textContent = "badge";
    const descriptor: IconDescriptor = { kind: "node", node };
    const rendered = renderIconDescriptor(descriptor);
    expect(rendered.textContent).toBe("badge");
    expect(rendered).not.toBe(node);
    expect(node.parentNode).toBeNull();
  });

  it("degrades unknown glyphs and removed React element icons to empty fragments", () => {
    expect(createIconSvg("not-a-real-glyph")).toBeNull();
    const fragment = renderIconDescriptor({
      kind: "glyph",
      name: "not-a-real-glyph",
    });
    expect(fragment.childNodes).toHaveLength(0);

    const LegacyIcon = forwardRef<SVGSVGElement>(function LegacyIcon(_props, ref) {
      return createElement("svg", { ref });
    });
    for (const legacy of [
      createElement(LegacyIcon),
      createElement("span", null, "legacy"),
    ]) {
      const node = renderIconDescriptor(
        legacy as unknown as IconDescriptor,
      );
      expect(node.childNodes).toHaveLength(0);
    }
    class ClassIcon {
      render() {
        return null;
      }
    }
    expect(
      renderIconDescriptor(new ClassIcon() as unknown as IconDescriptor).childNodes,
    ).toHaveLength(0);
  });
});
