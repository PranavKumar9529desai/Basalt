/**
 * Public API contract for `src/index.ts` (the package barrel).
 *
 * Two surfaces, pinned differently:
 * 1. Barrel — the exact runtime value exports consumers import from
 *    `@workspace/editor`. This is a consumer contract, not an inventory
 *    copy: names are kept when apps/desktop (or packages/views) import them,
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
// and carry the types apps/desktop imports.
import type { FrontmatterModel as TypesFrontmatter } from "@workspace/editor/types";
import type { PasteRichChoice as PasteChoiceType } from "@workspace/editor/paste-extension";
const EXPECTED_VALUE_EXPORTS = [
  "DEFAULT_EDITOR_SETTINGS",
  "EMPTY_RAIL_SNAPSHOT",
  "MERMAID_APPEARANCE_EVENT",
  "RAIL_DEBOUNCE_MS",
  "RailController",
  "buildRailSnapshot",
  "headingsRailProvider",
  "railControllerFor",
  "railExtension",
  "resolveActiveRailItem",
  "activeNoteTitle",
  "attachScrollHeader",
  "blockLanguageDescriptors",
  "bodyStart",
  "builtinBlockLanguages",
  "buildPluginExtensions",
  "captureFoldInfo",
  "clearDrawingSvgCache",
  "clearMathCache",
  "clearMermaidCache",
  "collectNoteOutline",
  "contextMenuExtension",
  "createEditorExtensionGroups",
  "createEditorExtensions",
  "createStandaloneLivePreviewExtensions",
  "editorSettingsCompartment",
  "editorSettingsExtensions",
  "extractContextMenuState",
  "findActiveMarkdownEditor",
  "findSubpathOffset",
  "foldAllTargets",
  "foldEffectsFor",
  "foldLess",
  "foldMore",
  "foldSettingsCompartment",
  "foldSettingsConfig",
  "foldSettingsExtensions",
  "foldSettingsFacet",
  "handleTagsInLine",
  "hasTaskInSelection",
  "hasTextFrontmatterOpener",
  "headingText",
  "invalidateBlockWidgets",
  "invalidateBlockWidgetsForPaths",
  "isBlockLanguageTag",
  "openComposerSession",
  "isPointInsideSelection",
  "linkHoverPlugin",
  "openFind",
  "parsePluginExtension",
  "readingExtensions",
  "registerBlockLanguage",
  "readingModeExtras",
  "reconcileSelection",
  "renderModeFacet",
  "renderModeReading",
  "requestPreviewRebuild",
  "sanitizeHtml",
  "searchQueryAt",
  "HIGHLIGHT_COLORS",
  "TASK_INSERT_FLOW_ID",
  "targetFromWikiLinkNode",
  "toggleFoldTargets",
  "toggleTaskCheckbox",
  "unfoldDisabledFolds",
  "unregisterBlockLanguage",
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
    expect(editor.attachScrollHeader).toBeTypeOf("function");
    expect(editor.findActiveMarkdownEditor).toBeTypeOf("function");
    expect(editor.requestPreviewRebuild).toBeTypeOf("function");
  });

  it("exposes the block-language descriptor surface", () => {
    expect(editor.blockLanguageDescriptors).toBeTypeOf("function");
    expect(editor.builtinBlockLanguages).toBeTypeOf("function");
    expect(editor.isBlockLanguageTag).toBeTypeOf("function");
  });

  it("exposes the one-call plugin block-language registration surface", () => {
    expect(editor.registerBlockLanguage).toBeTypeOf("function");
    expect(editor.unregisterBlockLanguage).toBeTypeOf("function");
    expectTypeOf<editor.PluginBlockLanguageConfig>().toBeObject();
    expectTypeOf<editor.BlockLanguageRegistration>().toBeObject();
  });

  it("exposes render-mode and preview utilities", () => {
    expect(editor.renderModeReading).toBeDefined();
    expect(editor.sanitizeHtml).toBeTypeOf("function");
    expect(editor.handleTagsInLine).toBeTypeOf("function");
  });

  it("keeps consumer-facing type exports (compile-time)", () => {
    // apps/desktop imports these types from the barrel — a rename or drop
    // here fails this check at build time, not at runtime.
    expectTypeOf<editor.EditorConfig>().toBeObject();
    expectTypeOf<editor.EditorSettings>().toBeObject();
    expectTypeOf<editor.FoldInfo>().toBeObject();
    expectTypeOf<editor.NoteOutline>().toBeObject();
    expectTypeOf<editor.EditorExtensionGroups>().toBeObject();
    expectTypeOf<editor.ContextMenuLinkTarget>().toBeObject();
    expectTypeOf<editor.ContextMenuState>().toBeObject();
    expectTypeOf<editor.TaskQuery>().toBeObject();
    expectTypeOf<editor.QueryResult>().toBeObject();
    expectTypeOf<editor.TaskRowActionFn>().toBeFunction();
    expectTypeOf<editor.EditorCapabilities>().toBeObject();
    expectTypeOf<editor.BlockLanguageDescriptor>().toBeObject();
    expectTypeOf<editor.BuiltinBlockLanguage>().toBeObject();
    expectTypeOf<editor.ComposerStepRequest>().toBeObject();
    expectTypeOf<editor.ComposerResolve>().toBeFunction();
  });

  it("keeps the exact signatures of widely-mocked re-exports (compile-time)", () => {
    expectTypeOf(editor.sanitizeHtml).toEqualTypeOf<(raw: string) => string>();
    expectTypeOf(editor.handleTagsInLine).toBeFunction();
    expectTypeOf(editor.createEditorExtensions).toBeFunction();
  });
});
import * as pure from "../../src/pure/index";

describe("@workspace/editor/pure subpath — consumer contract", () => {
  it("exposes pure text helpers without CodeMirror dependencies", () => {
    expect(pure.hasLeadingFrontmatter).toBeTypeOf("function");
    expect(pure.frontmatterBounds).toBeTypeOf("function");
    expect(pure.hasFrontmatterOpener).toBeTypeOf("function");
    expect(pure.strictFenceLine).toBeTypeOf("function");
    expect(pure.splitLeadingFrontmatter).toBeTypeOf("function");
    expect(pure.buildTaskLine).toBeTypeOf("function");
    expect(pure.statusToCheckboxChar).toBeTypeOf("function");
    expect(pure.statusFromCheckboxChar).toBeTypeOf("function");
  });
});

describe("@workspace/editor subpath contract — documented entry points", () => {
  it("keeps each documented subpath resolvable", async () => {
    // Compile-time: apps/desktop imports these types from the subpaths.
    expectTypeOf<TypesFrontmatter>().toBeObject();
    expectTypeOf<PasteChoiceType>().toEqualTypeOf<
      "keep-formatting" | "plain-text"
    >();

    // Watchdog / perf tooling (apps/desktop devBenchmarks).
    const watchdog = await import("@workspace/editor/watchdog");
    expect(watchdog.startWatchdog).toBeTypeOf("function");
    expect(watchdog.stopWatchdog).toBeTypeOf("function");
    expect(watchdog.getWatchdogStats).toBeTypeOf("function");
    expect(watchdog.formatWatchdogReport).toBeTypeOf("function");

    // EditorLens (apps/desktop devLens commands).
    const lensApi = await import("@workspace/editor/lens");
    expect(lensApi.lens.attach).toBeTypeOf("function");
    expect(lensApi.lens.detach).toBeTypeOf("function");
    expect(lensApi.lens.toggle).toBeTypeOf("function");
    expect(lensApi.lens.reset).toBeTypeOf("function");
    expect(lensApi.lens.flush).toBeTypeOf("function");
    expect(lensApi.lens.snapshot).toBeTypeOf("function");
    expect(lensApi.lens.formatReport).toBeTypeOf("function");

    const benchmark = await import("@workspace/editor/editor-benchmark");
    expect(benchmark.editorBenchmarkState).toBeDefined();
    expect(benchmark.runTypingBenchmark).toBeTypeOf("function");
    expect(benchmark.runIsolationBenchmark).toBeTypeOf("function");
    expect(benchmark.formatBenchmarkReport).toBeTypeOf("function");

    // Table mutations (apps/desktop table controls).
    const tables = await import("@workspace/editor/tables");
    expect(tables.insertRowAbove).toBeTypeOf("function");
    expect(tables.insertRowBelow).toBeTypeOf("function");
    expect(tables.deleteRow).toBeTypeOf("function");
    expect(tables.insertColumnLeft).toBeTypeOf("function");
    expect(tables.insertColumnRight).toBeTypeOf("function");
    expect(tables.deleteColumn).toBeTypeOf("function");
    expect(tables.moveColumn).toBeTypeOf("function");
    expect(tables.sortRowsByColumn).toBeTypeOf("function");
    expect(tables.tableToCsv).toBeTypeOf("function");
    expect(tables.evaluateTableFormulas).toBeTypeOf("function");

    const navigation = await import("@workspace/editor/table-navigation");
    expect(navigation.tablePositionAtCursor).toBeTypeOf("function");

    // Task signifiers (apps/desktop task markers + create-task modal).
    const signifiers = await import("@workspace/editor/task-signifiers");
    expect(signifiers.parseTaskSignifiers).toBeTypeOf("function");
    expect(signifiers.cycleStatus).toBeTypeOf("function");
    expect(signifiers.statusToCheckboxChar).toBeTypeOf("function");
    expect(signifiers.statusFromCheckboxChar).toBeTypeOf("function");

    // Paste extension (apps/desktop PasteAsPicker + controller types).
    const paste = await import("@workspace/editor/paste-extension");
    expect(paste.FORMAT_PASTE_MARKER).toBe("application/x-basalt-format-paste");
    expect(paste.cleanPaste).toBeTypeOf("function");

    // Live preview (reading mode + rebuild effect).
    const live = await import("@workspace/editor/live-preview");
    expect(live.previewBuildModeFacet).toBeDefined();
    expect(live.requestPreviewRebuild).toBeTypeOf("function");

    const active = await import("@workspace/editor/active-editor");
    expect(active.findActiveMarkdownEditor).toBeTypeOf("function");

    const testUtils = await import("@workspace/editor/test-utils");
    expect(testUtils.makeCollector).toBeTypeOf("function");

    const pluginRuntime = await import("@workspace/editor/plugin-runtime");
    expect(pluginRuntime.buildPluginExtensions).toBeTypeOf("function");
    expect(pluginRuntime.parsePluginExtension).toBeTypeOf("function");
  });
});
