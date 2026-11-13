import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderMathHtml, clearMathCache } from "../../src/math/engine";
import { renderIn } from "../parity/harness";

/**
 * Regression pin for the two reported screenshots: math inside a GFM table
 * cell, and display math immediately under a callout paragraph line. Both must
 * end up as KaTeX, not literal `$…$`.
 *
 * The math cache is primed so the synchronous render path paints KaTeX HTML;
 * no timers, no waiting on the lazy import.
 */
describe("math rendering parity (reported regressions)", () => {
  beforeEach(() => {
    clearMathCache();
  });

  it("renders inline math inside a GFM table cell", async () => {
    // The formula from the reported note; priming the cache makes the static
    // renderer paint KaTeX synchronously.
    const formula =
      "f(x) = \\frac{1}{\\sigma \\sqrt{2\\pi}} e^{-\\frac{1}{2}\\left(\\frac{x-\\mu}{\\sigma}\\right)^2}";
    await renderMathHtml(formula, false);
    const cell = renderIn("table-cell", `$${formula}$`);
    try {
      expect(cell.el.querySelector(".katex")).not.toBeNull();
      expect(cell.el.textContent).not.toContain("\\frac");
    } finally {
      cell.destroy();
    }
  });

  it("renders display math directly under a callout paragraph line", async () => {
    await renderMathHtml("\\cos \\theta = 1", true);
    const callout = renderIn(
      "callout",
      "Remember that Euler's formula allows expressing trigonometry in complex exponentials:\n$$\\cos \\theta = 1$$",
    );
    try {
      expect(callout.el.querySelector(".cm-callout-header")).not.toBeNull();
      // The block widget resolves its data through the kernel (async by
      // design), so wait for the paint rather than asserting a timing window.
      await vi.waitFor(() => {
        expect(callout.el.querySelector(".cm-math-block .katex")).not.toBeNull();
      });
      expect(callout.el.textContent).not.toContain("$$");
    } finally {
      callout.destroy();
    }
  });
});
