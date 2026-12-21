// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import {
  buildPrintStyles,
  renderAndPrint,
  sanitizeFileName,
  waitForNoteEmbeds,
} from "./pdf";
import { DEFAULT_EXPORT_OPTIONS } from "../types";
import type { PreviewDeps } from "../../search/types";

const options = (over: Partial<typeof DEFAULT_EXPORT_OPTIONS> = {}) => ({
  ...DEFAULT_EXPORT_OPTIONS,
  ...over,
});

describe("sanitizeFileName", () => {
  it("strips characters illegal in filenames", () => {
    expect(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe("abcdefghij");
  });

  it("trims and never returns a blank name", () => {
    expect(sanitizeFileName("   spaced   ")).toBe("spaced");
    expect(sanitizeFileName("   ")).toBe("Untitled");
    expect(sanitizeFileName("///")).toBe("Untitled");
  });
});

describe("buildPrintStyles", () => {
  it("uses portrait dimensions by default", () => {
    const css = buildPrintStyles(options());
    // A4 portrait: 210mm wide, 297mm tall.
    expect(css).toContain("size: 210mm 297mm;");
  });

  it("swaps the page box in landscape", () => {
    const css = buildPrintStyles(options({ orientation: "landscape" }));
    expect(css).toContain("size: 297mm 210mm;");
  });

  it("honours every page size", () => {
    expect(buildPrintStyles(options({ pageSize: "Letter" }))).toContain(
      "size: 8.5in 11in;",
    );
    expect(buildPrintStyles(options({ pageSize: "Legal" }))).toContain(
      "size: 8.5in 14in;",
    );
  });

  it("falls back to A4 for an unknown page size", () => {
    // Defensive: the select is typed, but the CSS must stay valid.
    const css = buildPrintStyles(
      options({ pageSize: "Huge" as unknown as "A4" }),
    );
    expect(css).toContain("size: 210mm 297mm;");
  });

  it("only injects the theme reset when the theme is excluded", () => {
    const withTheme = buildPrintStyles(options({ includeTheme: true }));
    const withoutTheme = buildPrintStyles(options({ includeTheme: false }));
    // The reset force-blacks everything; it must only appear when the
    // user asked to drop the theme.
    expect(withTheme).not.toContain("color: #000 !important");
    expect(withoutTheme).toContain("color: #000 !important");
    expect(withoutTheme.length).toBeGreaterThan(withTheme.length);
  });

  it("always scopes the printed output to the preview container", () => {
    const css = buildPrintStyles(options());
    expect(css).toContain("#export-preview-container");
    expect(css).toContain("visibility: hidden");
    expect(css).toContain("visibility: visible !important");
  });

  it("hides note-embed chrome and lifts the inline height clip when printing", () => {
    const css = buildPrintStyles(options());
    expect(css).toContain("#export-preview-container .cm-note-embed {");
    expect(css).toContain("max-height: none !important");
    expect(css).toContain("overflow: visible !important");
    expect(css).toContain("#export-preview-container .cm-note-embed-fold");
    expect(css).toContain("#export-preview-container .cm-note-embed-open");
    expect(css).toContain("#export-preview-container .cm-note-embed-title");
    expect(css).toMatch(
      /#export-preview-container \.cm-note-embed-fold,[\s\S]*display: none !important/,
    );
  });
});

describe("renderAndPrint", () => {
  it("renders a note embed through the reading surface before printing", async () => {
    let printedText = "";
    let printedHasEmbed = false;
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      const container = document.getElementById("export-preview-container");
      printedText = container?.textContent ?? "";
      printedHasEmbed = container?.querySelector(".cm-note-embed") !== null;
    });
    const deps: PreviewDeps = {
      parseFrontmatter: () => null,
      runQuery: async () => ({ columns: [], rows: [], total: 0 }),
      runTasksQuery: async () => ({ columns: [], rows: [], total: 0 }),
      resolveAsset: () => null,
      onOpenLink: () => {},
      openExternalLink: () => {},
      sourcePath: () => "Host.md",
      findLinkTarget: () => ({ path: "Target.md", type: "note" }),
      readNoteText: async () => "# Target\n\nEmbedded body.",
      resolveSubpath: () => null,
    };
    try {
      await renderAndPrint("![[Target]]", "note", options(), deps);
      expect(print).toHaveBeenCalledTimes(1);
      expect(printedHasEmbed).toBe(true);
      expect(printedText).toContain("Embedded body.");
    } finally {
      print.mockRestore();
    }
  });

  it("scopes relative media to the note path passed to the export", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const resolveAsset = vi.fn(() => "asset://pic");
    const deps: PreviewDeps = {
      parseFrontmatter: () => null,
      runQuery: async () => ({ columns: [], rows: [], total: 0 }),
      runTasksQuery: async () => ({ columns: [], rows: [], total: 0 }),
      resolveAsset,
      onOpenLink: () => {},
      openExternalLink: () => {},
    };
    try {
      await renderAndPrint(
        "![[./pic.png]]",
        "note",
        options(),
        deps,
        "notes/Host.md",
      );
      expect(resolveAsset).toHaveBeenCalledWith("./pic.png", "notes/Host.md");
    } finally {
      print.mockRestore();
    }
  });
});

describe("waitForNoteEmbeds", () => {
  /** The one thing the wait needs from a container: does a loading embed
   *  still match? A plain object keeps this suite DOM-free. */
  function containerWith(settled: () => boolean) {
    const marker = {} as Element;
    return {
      querySelector: (selector: string) =>
        selector.includes("loading") && !settled() ? marker : null,
    };
  }

  it("resolves immediately when the surface has no embeds", async () => {
    await expect(waitForNoteEmbeds(containerWith(() => true))).resolves
      .toBeUndefined();
  });

  it("waits for the loading marker to settle", async () => {
    vi.useFakeTimers();
    try {
      let ready = false;
      let done = false;
      const waiting = waitForNoteEmbeds(containerWith(() => ready), {
        timeoutMs: 500,
        intervalMs: 50,
      }).then(() => {
        done = true;
      });

      await vi.advanceTimersByTimeAsync(100);
      expect(done).toBe(false);

      ready = true;
      await vi.advanceTimersByTimeAsync(50);
      await waiting;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up at the timeout instead of hanging on a stuck embed", async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      const waiting = waitForNoteEmbeds(containerWith(() => false), {
        timeoutMs: 200,
        intervalMs: 50,
      }).then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(250);
      await waiting;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
