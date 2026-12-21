/**
 * Editor settings that are applied to the CodeMirror view.
 *
 * These live in `packages/editor` (not the settings feature): the values are
 * injected by the host through `ViewServices`, exactly like the paste policy,
 * so this package never imports app state. The controller owns the
 * `Compartment` instance and reconfigures it when a setting changes.
 */
import { closeBrackets } from "@codemirror/autocomplete";
import { indentUnit } from "@codemirror/language";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";
import { spellcheckEnabledFacet } from "./facets";
import { floatingToolbarExtension } from "./input/floating-toolbar";
import { insertPlaceholderExtension } from "./insert/placeholder";
import { spellcheckExclusionsPlugin } from "./syntax/spellcheck-exclusions";

export interface EditorSettings {
  /** "2" / "4" spaces, or "tab" (literal tabs, size 4). */
  tabSize: "2" | "4" | "tab";
  autoPairBrackets: boolean;
  spellcheck: boolean;
  showLineNumbers: boolean;
  readableLineLength: boolean;
  /** Allow heading-section folds (Obsidian `foldHeading`). */
  foldHeading: boolean;
  /** Allow indented-block/list folds (Obsidian `foldIndent`). */
  foldIndent: boolean;
  showFloatingToolbar?: boolean;
  /** Show "Press / to insert blocks" hint on focused empty lines (live mode). */
  showInsertPlaceholder?: boolean;
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  tabSize: "2",
  autoPairBrackets: true,
  spellcheck: true,
  showLineNumbers: false,
  readableLineLength: true,
  foldHeading: true,
  foldIndent: true,
  showFloatingToolbar: false,
  showInsertPlaceholder: false,
};

/** One compartment for every setting applied through this module. Lives in
 *  the edit-mode extension group; reading mode does not carry line numbers or
 *  auto-pairing. */
export const editorSettingsCompartment = new Compartment();

export function editorSettingsExtensions(
  settings: EditorSettings,
): Extension {
  const useTab = settings.tabSize === "tab";
  const size = useTab ? 4 : Number(settings.tabSize);
  return [
    EditorState.tabSize.of(size),
    EditorView.contentAttributes.of({
      spellcheck: settings.spellcheck ? "true" : "false",
    }),
    spellcheckEnabledFacet.of(settings.spellcheck),
    ...(settings.spellcheck ? [spellcheckExclusionsPlugin] : []),
    indentUnit.of(useTab ? "\t" : " ".repeat(size)),
    ...(settings.autoPairBrackets ? [closeBrackets()] : []),
    ...(settings.showLineNumbers ? [lineNumbers()] : []),
    ...(settings.showFloatingToolbar ? floatingToolbarExtension : []),
    ...(settings.showInsertPlaceholder ? insertPlaceholderExtension : []),
    // The base theme sets every content block to
    // `max-width: var(--sat-editor-readable-width, 700px)`. Overriding the
    // variable on the editor element switches the reading width off without
    // touching the base stylesheet.
    ...(settings.readableLineLength
      ? []
      : [
          EditorView.theme({
            "&": { "--sat-editor-readable-width": "none" },
          }),
        ]),
  ];
}
