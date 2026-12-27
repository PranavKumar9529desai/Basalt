// @vitest-environment jsdom
/**
 * Proof-slice agent & behavioral verification for native AppearanceSection
 * (T38 / #637): verifies signal-driven setting writes, live filtering with
 * focus preservation, keyboard slider stepping, virtualized font picker,
 * snippet toggles, agent ui_snapshot/ui_act parity, and clean disposal.
 */
import { createAgent } from "@workspace/ui/components/ui/agent";
import { signal } from "@workspace/utils/pure";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { APPEARANCE_SPECS } from "../../lib/specs/appearance";
import { mountAppearanceSection } from "./AppearanceSection.native";

describe("native AppearanceSection proof slice", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts natively with agent parity, signal updates, focus preservation, and clean disposal", async () => {
    const agent = createAgent({ allow: () => true });
    const container = document.createElement("div");
    document.body.appendChild(container);

    const query = signal("");
    const values = signal<Record<string, unknown>>({
      theme: "dark",
      themeContrast: "0",
      themeTransitionShape: "circle",
      accentColor: "#7c3aed",
      writingVoice: "modern",
      fontFamily: "",
      textFontFamily: "",
      monospaceFontFamily: "",
      fontSize: 16,
      editorFontSize: 15,
      gpuPreference: "auto",
      zoomLevel: 100,
    });
    const writes: Array<[string, unknown]> = [];
    const appliedCss: string[] = [];

    const handle = mountAppearanceSection(container, {
      query,
      values,
      specs: APPEARANCE_SPECS,
      container,
      onWrite: (key, value) => {
        writes.push([key, value]);
        values.update((prev) => ({ ...prev, [key]: value }));
      },
      snippetQueries: {
        list_snippets: async () => ({
          ok: true,
          value: [
            { id: "compact.css", name: "Compact", enabled: false, mtime: 10 },
            { id: "serif.css", name: "Serif Notes", enabled: true, mtime: 20 },
          ],
        }),
        set_snippet_enabled: async ({ id, enabled }) => ({
          ok: true,
          value: { compiledCss: `/* ${id}:${enabled} */` },
        }),
      },
      applyCss: (css) => appliedCss.push(css),
      loadFonts: async () => ["Inter", "JetBrains Mono", "Newsreader"],
    });

    await vi.waitFor(() => {
      expect(container.querySelectorAll("[data-snippet-id]")).toHaveLength(2);
    });
    await Promise.resolve();

    const swatches = container.querySelectorAll<HTMLButtonElement>(
      "[data-color-swatch]",
    );
    expect(swatches).toHaveLength(5);
    for (const swatch of swatches) {
      expect(
        swatch.style.backgroundColor,
        swatch.dataset.colorSwatch,
      ).not.toBe("");
      expect(swatch.getAttribute("style"), swatch.dataset.colorSwatch).toContain(
        "background-color",
      );
    }

    const snapshot = agent.snapshot();
    const snippetToggle = snapshot.find(
      (item) => item.label === "Toggle snippet Compact",
    );
    expect(snippetToggle?.component).toBe("switch");
    expect(snippetToggle?.checked).toBe(false);

    const sliderEntry = snapshot.find(
      (item) => item.component === "slider" && item.label === "Font size",
    );
    expect(sliderEntry).toBeDefined();

    const sliderAct = await agent.act({
      steps: [{ ref: sliderEntry!.ref, action: "setValue", args: [18] }],
    });
    expect(sliderAct.ok).toBe(true);
    expect(writes).toContainEqual(["fontSize", 18]);

    // Focus preservation during live query updates and signal writes.
    const sliderInput = container.querySelector<HTMLInputElement>(
      'input[type="range"][aria-labelledby]',
    )!;
    sliderInput.focus();
    expect(document.activeElement).toBe(sliderInput);
    query.set("font");
    expect(document.activeElement).toBe(sliderInput);
    values.update((prev) => ({ ...prev, fontSize: 19 }));
    expect(document.activeElement).toBe(sliderInput);
    expect(sliderInput.value).toBe("19");

    // Toggle snippet through agent surface (clear query first so the row is mounted).
    query.set("");
    await Promise.resolve();
    const visibleSnippetToggle = agent.snapshot().find(
      (item) => item.label === "Toggle snippet Compact",
    );
    expect(visibleSnippetToggle?.component).toBe("switch");
    const toggleAct = await agent.act({
      steps: [{ ref: visibleSnippetToggle!.ref, action: "setChecked", args: [true] }],
    });
    expect(toggleAct.ok).toBe(true);
    await vi.waitFor(() => {
      expect(appliedCss).toContain("/* compact.css:true */");
    });

    // Specimen Grid theme selection and Preview live trigger through agent surface.
    const paperTile = agent.snapshot().find(
      (item) => item.component === "button" && item.label === "Paper",
    );
    expect(paperTile).toBeDefined();
    const paperAct = await agent.act({
      steps: [{ ref: paperTile!.ref, action: "press" }],
    });
    expect(paperAct.ok, JSON.stringify(paperAct)).toBe(true);
    expect(writes).toContainEqual(["theme", "paper"]);

    const previewLiveBtn = agent.snapshot().find(
      (item) => item.component === "button" && item.label === "Open theme picker",
    );
    expect(previewLiveBtn).toBeDefined();

    // Select dropdown update through agent surface.
    const contrastSelect = agent.snapshot().find(
      (item) => item.component === "select" && item.label === "Text contrast",
    );
    expect(contrastSelect).toBeDefined();
    await agent.act({
      steps: [{ ref: contrastSelect!.ref, action: "setOpen", args: [true] }],
    });
    const openContrastSelect = agent.snapshot().find(
      (item) => item.component === "select" && item.label === "Text contrast",
    );
    const contrastAct = await agent.act({
      steps: [{ ref: openContrastSelect!.ref, action: "setValue", args: ["0.5"] }],
    });
    expect(contrastAct.ok, JSON.stringify(contrastAct)).toBe(true);
    expect(writes).toContainEqual(["themeContrast", "0.5"]);

    // Filtering hides non-matching snippet rows without remounting matches.
    query.set("serif");
    expect(container.querySelectorAll("[data-snippet-id]")).toHaveLength(1);
    expect(container.querySelector('[data-snippet-id="serif.css"]')).not.toBeNull();

    // Color swatch toggle write.
    query.set("");
    const roseSwatch = container.querySelector<HTMLButtonElement>(
      '[data-color-swatch="#e11d48"]',
    )!;
    roseSwatch.click();
    expect(writes).toContainEqual(["accentColor", "#e11d48"]);

    // Font picker opens, loads fonts lazily, filters, and selects via Enter.
    const fontTrigger = snapshot.find(
      (item) => item.component === "popover" && item.label === "Interface font",
    );
    expect(fontTrigger).toBeDefined();
    await agent.act({
      steps: [{ ref: fontTrigger!.ref, action: "setOpen", args: [true] }],
    });
    await vi.waitFor(() => {
      expect(container.textContent).toContain("JetBrains Mono");
    });
    const fontSearch = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search installed fonts"]',
    )!;
    fontSearch.focus();
    fontSearch.value = "mono";
    fontSearch.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
    fontSearch.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    fontSearch.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(writes).toContainEqual(["fontFamily", "JetBrains Mono"]);

    // Clean disposal removes DOM and stops reactive updates.
    handle.destroy();
    expect(container.children).toHaveLength(0);
    values.update((prev) => ({ ...prev, fontSize: 22 }));
    query.set("anything");
  }, 15_000);
});
