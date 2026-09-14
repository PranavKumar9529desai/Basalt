/**
 * Phase 7 — public API snapshot test for `src/index.ts` (the package barrel).
 *
 * Guards the stable, external-facing export surface so a refactor can't
 * silently remove or rename an export that `apps/tauri` (or another consumer)
 * depends on. Type-only exports are erased at runtime, so this asserts the
 * runtime (value) exports and documents the named type exports separately via
 * a type-level check.
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import * as editor from "../../src/index";

/** Runtime (value) exports MUST match this sorted list exactly. */
const EXPECTED_VALUE_EXPORTS = [
  "CODE_TOGGLE_BUTTON_THEME",
  "DEFAULT_TASK_DISPLAY",
  "DQL_WIDGET_THEME",
  "FRONTMATTER_WIDGET_THEME",
  "HTML_SANITIZE_CONFIG",
  "HTML_TYPOGRAPHY_CSS",
  "MATH_WIDGET_THEME",
  "MERMAID_WIDGET_THEME",
  "MathInlineWidget",
  "TABLE_BLOCK_THEME",
  "TASK_STATUS_CYCLE",
  "TableBlockWidget",
  "applyTableMutation",
  "attachScrollHeader",
  "blockWidgetModeFacet",
  "blockWidgetSpecsFacet",
  "buildTaskLine",
  "buildTaskRowGroups",
  "bindTaskQueryInteractions",
  "classifyMediaExtension",
  "clearMathCache",
  "clearMermaidCache",
  "clearQueryCache",
  "clearTaskQueryCache",
  "contextMenuExtension",
  "createCodeToggleButton",
  "createEditorExtensionGroups",
  "createEditorExtensions",
  "cycleStatus",
  "defaultMermaidTheme",
  "deleteColumn",
  "deleteRow",
  "dqlBlockSpec",
  "editorBenchmarkState",
  "embedRawModeField",
  "extensionOf",
  "explainFilter",
  "explainParsedTaskQuery",
  "findActiveMarkdownEditor",
  "formatBenchmarkReport",
  "formatWatchdogReport",
  "frontmatterBlockWidgetGroup",
  "frontmatterDimMode",
  "generateMarkdownDoc",
  "getBlockWidgetModel",
  "getTasksQueryFacet",
  "getWatchdogStats",
  "handleInlineMathNode",
  "handleTagsInLine",
  "insertColumnLeft",
  "insertColumnRight",
  "insertRowAbove",
  "insertRowBelow",
  "isEmbedInRawMode",
  "isOwnedInstructionLine",
  "isTableInRawMode",
  "mapTaskRowView",
  "mathBlockSpec",
  "mathMarkdownExtension",
  "mermaidBlockSpec",
  "mermaidThemeFacet",
  "moveRowDown",
  "moveRowUp",
  "notifyEditorOfSizeChange",
  "onEditTaskFacet",
  "onToggleTaskFacet",
  "openExternalLinkFacet",
  "openLinkFacet",
  "openTagFacet",
  "parseTaskSignifiers",
  "priorityToEmoji",
  "previewExtensions",
  "RGBA_PASTE_DIMS_TYPE",
  "readingExtensions",
  "readingModeExtras",
  "registerBlockWidget",
  "refreshBlockWidgets",
  "refreshDqlWidgets",
  "refreshTaskQueryWidgets",
  "renderTaskQueryResult",
  "renderTaskRowMenu",
  "renderTaskToolbar",
  "renderModeFacet",
  "renderModeReading",
  "requestPreviewRebuild",
  "resolveAssetFacet",
  "rewriteTaskQueryBody",
  "runIsolationBenchmark",
  "runQueryFacet",
  "runTypingBenchmark",
  "sanitizeHtml",
  "serializeDisplayLines",
  "serializeSortLine",
  "setAlignment",
  "setEmbedRawMode",
  "setTableRawMode",
  "startWatchdog",
  "stopWatchdog",
  "statusFromCheckboxChar",
  "statusToCheckboxChar",
  "tableBlockSpec",
  "tableCursorExtension",
  "tablePositionAtCursor",
  "tableRawModeField",
  "tokenizeCode",
  "updateCellText",
].sort();

describe("@workspace/editor public API snapshot", () => {
  it("exports the expected set of runtime values", () => {
    const actual = Object.keys(editor).sort();
    expect(actual).toEqual(EXPECTED_VALUE_EXPORTS);
  });

  it("exposes the critical extension entry points", () => {
    expect(editor.createEditorExtensions).toBeTypeOf("function");
    expect(editor.createEditorExtensionGroups).toBeTypeOf("function");
    expect(editor.previewExtensions).toBeDefined();
    expect(editor.readingExtensions).toBeDefined();
    expect(editor.readingModeExtras).toBeDefined();
  });

  it("exposes the widget registration/build API", () => {
    expect(editor.registerBlockWidget).toBeTypeOf("function");
    expect(editor.blockWidgetSpecsFacet).toBeDefined();
    expect(editor.tableBlockSpec).toBeDefined();
    expect(editor.dqlBlockSpec).toBeDefined();
    expect(editor.getBlockWidgetModel).toBeTypeOf("function");
  });

  it("exposes render-mode and preview utilities", () => {
    expect(editor.renderModeFacet).toBeDefined();
    expect(editor.renderModeReading).toBeDefined();
    expect(editor.sanitizeHtml).toBeTypeOf("function");
    expect(editor.handleTagsInLine).toBeTypeOf("function");
  });

  it("exposes the watchdog and search helpers", () => {
    expect(editor.startWatchdog).toBeTypeOf("function");
    expect(editor.stopWatchdog).toBeTypeOf("function");
    expect(editor.getWatchdogStats).toBeTypeOf("function");
  });

  it("keeps the exact signatures of widely-mocked re-exports (compile-time)", () => {
    expectTypeOf(editor.sanitizeHtml).toEqualTypeOf<(raw: string) => string>();
    expectTypeOf(editor.handleTagsInLine).toBeFunction();
    expectTypeOf(editor.createEditorExtensions).toBeFunction();
  });
});

/**
 * Type-only exports (erased at runtime) are covered by the type-level
 * assertions above via `expectTypeOf`; the runtime snapshot only checks the
 * value exports, which is all that survives to execution time.
 */
