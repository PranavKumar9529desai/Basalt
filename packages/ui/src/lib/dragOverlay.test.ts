import { afterEach, describe, expect, it } from "vitest";
import { createViewportDragOverlay } from "./dragOverlay";

describe("createViewportDragOverlay", () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.body.removeAttribute("data-drag-shield-holders");
  });

  it("mounts ghost and indicator on document.body with translate3d transforms and shield", () => {
    const overlay = createViewportDragOverlay();
    const content = document.createElement("div");
    content.textContent = "Card";

    overlay.showGhost(content, 120, 240, 260);
    expect(overlay.ghostEl?.parentElement).toBe(document.body);
    expect(overlay.ghostEl?.style.transform).toBe("translate3d(120px, 240px, 0)");
    expect(overlay.ghostEl?.style.width).toBe("260px");
    expect(document.querySelector("[data-drag-shield]")).not.toBeNull();

    overlay.moveGhost(300, 150);
    expect(overlay.ghostEl?.style.transform).toBe("translate3d(300px, 150px, 0)");

    overlay.setIndicator(
      { x: 40, y: 180, width: 220, height: 2 },
      "horizontal",
    );
    expect(overlay.indicatorEl?.parentElement).toBe(document.body);
    expect(overlay.indicatorEl?.dataset.orientation).toBe("horizontal");
    expect(overlay.indicatorEl?.style.transform).toBe(
      "translate3d(40px, 180px, 0)",
    );
    expect(overlay.indicatorEl?.style.width).toBe("220px");
    expect(overlay.indicatorEl?.style.height).toBe("2px");

    overlay.clear();
    expect(overlay.ghostEl?.isConnected).toBe(false);
    expect(overlay.indicatorEl?.isConnected).toBe(false);
    expect(document.querySelector("[data-drag-shield]")).toBeNull();

    overlay.destroy();
    expect(overlay.ghostEl).toBeNull();
    expect(overlay.indicatorEl).toBeNull();
  });
});
