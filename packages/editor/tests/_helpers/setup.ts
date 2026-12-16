// Vitest globals + jest-dom matchers for editor tests.
import "@testing-library/jest-dom/vitest";
// Registers the DecorationReport custom matchers (toHaveLineClass, toHaveMark,
// toHaveReplace, …) via expect.extend — see assert-decorations.ts.
import "./assert-decorations";
// Registers the termination matcher (toReachCompletionWithin) — see
// termination-probe.ts.
import "./termination-probe";

// Do not mock PARSE_BUDGET_MS here. CM6 parses 20 ms at `EditorState.create`
// with a hardcoded budget of its own; the production constant only drives the
// idle catch-up pass and is pinned by block-widget-field.test.ts. Tests that
// assert on decorations force a complete tree locally with `ensureSyntaxTree`.

// jsdom lacks requestIdleCallback, which the editor's PreviewScheduler uses.
// Polyfill it to run the callback synchronously-ish via a macrotask.
if (typeof globalThis.requestIdleCallback !== "function") {
  (
    globalThis as unknown as { requestIdleCallback: unknown }
  ).requestIdleCallback = (cb: IdleRequestCallback) => {
    const start = performance.now();
    const handle = setTimeout(() => {
      cb({
        didTimeout: false,
        timeRemaining: () => Math.max(0, 50 - (performance.now() - start)),
      } as IdleDeadline);
    }, 1);
    return handle as unknown as number;
  };
}

// jsdom lacks Range layout; CodeMirror's measure pass calls getClientRects
// on ranges when measuring widget text (composer tests stub this locally).
if (typeof Range !== "undefined" && !Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
}

if (typeof globalThis.cancelIdleCallback !== "function") {
  (
    globalThis as unknown as { cancelIdleCallback: unknown }
  ).cancelIdleCallback = (handle: number) => clearTimeout(handle);
}
