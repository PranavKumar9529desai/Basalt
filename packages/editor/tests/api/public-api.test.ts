/**
 * Public API contract for `src/index.ts` (the package barrel).
 *
 * Two surfaces, pinned differently:
 * 1. Barrel — the exact runtime value exports consumers import from
 *    `@workspace/editor`. This is a consumer contract, not an inventory
 *    copy: names are kept when apps/tauri (or packages/views) import them,
 *    dropped when no external consumer touches them (they stay reachable
 *    via their home modules for internal tests).
 * 2. Subpaths — each documented `exports` entry must resolve and expose the
 *    names consumers import from it (watchdog, table-mutations, types, …).
 *
 * Type-only exports are erased at runtime, so consumer-facing types are
 * pinned via a compile-time `expectTypeOf` check instead of the runtime
 * snapshot.
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import * as editor from "../../src/index";
// Type-only subpath surfaces — compile-time proof these specifiers resolve
// and carry the types apps/tauri imports.
import type { FrontmatterModel as TypesFrontmatter } from "@workspace/editor/types";
import type { PasteRichChoice as PasteChoiceType } from "@workspace/editor/paste-extension";

/**
 * Runtime (value) exports MUST match this sorted list exactly. Any external
 * consumer importing another name from `@workspace/editor` must add it here
 * (and its re-export to `src/index.ts`) — that is the contract.
 */
const EXPECTED_VALUE_EXPORTS = [
  "RGBA_PASTE_DIMS_TYPE",
  "attachScrollHeader",
  "buildTaskLine",
  "clearQueryCache",
  "clearTaskQueryCache",
  "contextMenuExtension",
  "createEditorExtensionGroups",
  "createEditorExtensions",
  "cycleStatus",
  "deleteColumn",
  "deleteRow",
  "editorBenchmarkState",
  "findActiveMarkdownEditor",
  "formatBenchmarkReport",
  "formatWatchdogReport",
  "getBlockWidgetModel",
  "getWatchdogStats",
  "handleTagsInLine",
  "insertColumnLeft",
  "insertColumnRight",
  "insertRowAbove",
  "insertRowBelow",
  "parseTaskSignifiers",
  "readingExtensions",
  "readingModeExtras",
  "refreshBlockWidgets",
  "refreshTaskQueryWidgets",
  "renderModeReading",
  "requestPreviewRebuild",
  "runIsolationBenchmark",
  "runTypingBenchmark",
  "sanitizeHtml",
  "startWatchdog",
  "statusFromCheckboxChar",
  "statusToCheckboxChar",
  "stopWatchdog",
  "tablePositionAtCursor",
].sort();

describe("@workspace/editor barrel — consumer contract", () => {
  it("exports exactly the value surface consumers import", () => {
    const actual = Object.keys(editor).sort();
    expect(actual).toEqual(EXPECTED_VALUE_EXPORTS);
  });

  it("exposes the critical extension entry points", () => {
    expect(editor.createEditorExtensions).toBeTypeOf("function");
    expect(editor.createEditorExtensionGroups).toBeTypeOf("function");
    expect(editor.readingExtensions).toBeDefined();
    expect(editor.readingModeExtras).toBeDefined();
  });

  it("exposes the live-preview and editor-surface entry points", () => {
    expect(editor.getBlockWidgetModel).toBeTypeOf("function");
    expect(editor.attachScrollHeader).toBeTypeOf("function");
    expect(editor.buildTaskLine).toBeTypeOf("function");
    expect(editor.findActiveMarkdownEditor).toBeTypeOf("function");
  });

  it("exposes render-mode and preview utilities", () => {
    expect(editor.renderModeReading).toBeDefined();
    expect(editor.sanitizeHtml).toBeTypeOf("function");
    expect(editor.handleTagsInLine).toBeTypeOf("function");
  });

  it("exposes the watchdog and search helpers", () => {
    expect(editor.startWatchdog).toBeTypeOf("function");
    expect(editor.stopWatchdog).toBeTypeOf("function");
    expect(editor.getWatchdogStats).toBeTypeOf("function");
  });

  it("keeps consumer-facing type exports (compile-time)", () => {
    // apps/tauri imports these types from the barrel — a rename or drop
    // here fails this check at build time, not at runtime.
    expectTypeOf<editor.EditorConfig>().toBeObject();
    expectTypeOf<editor.EditorExtensionGroups>().toBeObject();
    expectTypeOf<editor.ContextMenuState>().toBeObject();
    expectTypeOf<editor.TaskQuery>().toBeObject();
    expectTypeOf<editor.QueryResult>().toBeObject();
    expectTypeOf<editor.TaskRowActionFn>().toBeFunction();
    expectTypeOf<editor.PasteRichChoice>().toEqualTypeOf<
      "keep-formatting" | "plain-text"
    >();
    expectTypeOf<editor.AmbiguousPasteRequest>().toBeObject();
  });

  it("keeps the exact signatures of widely-mocked re-exports (compile-time)", () => {
    expectTypeOf(editor.sanitizeHtml).toEqualTypeOf<(raw: string) => string>();
    expectTypeOf(editor.handleTagsInLine).toBeFunction();
    expectTypeOf(editor.createEditorExtensions).toBeFunction();
  });
});

describe("@workspace/editor subpath contract — documented entry points", () => {
  it("keeps each documented subpath resolvable", async () => {
    // Compile-time: apps/tauri imports these types from the subpaths.
    expectTypeOf<TypesFrontmatter>().toBeObject();
    expectTypeOf<PasteChoiceType>().toEqualTypeOf<
      "keep-formatting" | "plain-text"
    >();

    // Watchdog / perf tooling (apps/tauri devBenchmarks).
    const watchdog = await import("@workspace/editor/watchdog");
    expect(watchdog.startWatchdog).toBeTypeOf("function");
    expect(watchdog.stopWatchdog).toBeTypeOf("function");
    expect(watchdog.getWatchdogStats).toBeTypeOf("function");
    expect(watchdog.formatWatchdogReport).toBeTypeOf("function");

    const benchmark = await import("@workspace/editor/editor-benchmark");
    expect(benchmark.editorBenchmarkState).toBeDefined();
    expect(benchmark.runTypingBenchmark).toBeTypeOf("function");
    expect(benchmark.runIsolationBenchmark).toBeTypeOf("function");
    expect(benchmark.formatBenchmarkReport).toBeTypeOf("function");

    // Table mutations (apps/tauri table controls).
    const mutations = await import("@workspace/editor/table-mutations");
    expect(mutations.insertRowAbove).toBeTypeOf("function");
    expect(mutations.insertRowBelow).toBeTypeOf("function");
    expect(mutations.deleteRow).toBeTypeOf("function");
    expect(mutations.insertColumnLeft).toBeTypeOf("function");
    expect(mutations.insertColumnRight).toBeTypeOf("function");
    expect(mutations.deleteColumn).toBeTypeOf("function");

    const navigation = await import("@workspace/editor/table-navigation");
    expect(navigation.tablePositionAtCursor).toBeTypeOf("function");

    // Task signifiers (apps/tauri task markers + create-task modal).
    const signifiers = await import("@workspace/editor/task-signifiers");
    expect(signifiers.parseTaskSignifiers).toBeTypeOf("function");
    expect(signifiers.cycleStatus).toBeTypeOf("function");
    expect(signifiers.statusToCheckboxChar).toBeTypeOf("function");

    // Paste extension (apps/tauri PasteAsPicker + controller types).
    const paste = await import("@workspace/editor/paste-extension");
    expect(paste.RGBA_PASTE_DIMS_TYPE).toBeDefined();

    // Live preview model (apps/tauri frontmatter + reading mode).
    const live = await import("@workspace/editor/live-preview");
    expect(live.getBlockWidgetModel).toBeTypeOf("function");

    const active = await import("@workspace/editor/active-editor");
    expect(active.findActiveMarkdownEditor).toBeTypeOf("function");

    // Types used by the frontmatter engine + task-line spec.
    const taskLine = await import("@workspace/editor/task-line");
    expect(taskLine.buildTaskLine).toBeTypeOf("function");

    const testUtils = await import("@workspace/editor/test-utils");
    expect(testUtils.makeCollector).toBeTypeOf("function");
  });
});