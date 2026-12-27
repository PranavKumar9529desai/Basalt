import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdownLanguage } from "@codemirror/lang-markdown";
import type { Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  DEFAULT_EDITOR_SETTINGS,
  editorSettingsExtensions,
  type EditorSettings,
} from "../editor-settings";
import { TASK_CHECKBOX_THEME } from "../input/task-list";
import { BASE_EDITOR_THEME } from "../styling/base";
import { codeSyntaxHighlightingExtension } from "../syntax/code-highlight-style";
import { matchCodeLanguage } from "../syntax/code-languages";
import { createBasaltGrammar } from "../syntax/registry";
import { windowedMarkdown } from "../syntax/windowed-parser";
import { LIVE_PREVIEW_THEME, livePreviewPlugin } from "./live-preview";

/**
 * Vault-free, standalone Markdown Live Preview extension stack for surfaces
 * with no `VaultRuntime` (such as the welcome splash workspace preview).
 * Reuses Basalt's real grammar, syntax highlighting, Live Preview mark hiding,
 * cursor token reveal, and base typography theme while omitting vault-coupled
 * overlays (slash menu, hover-peek popovers, context menus, and persistence).
 */
export function createStandaloneLivePreviewExtensions(
  overrides?: Partial<EditorSettings>,
): Extension[] {
  const settings: EditorSettings = {
    ...DEFAULT_EDITOR_SETTINGS,
    ...overrides,
  };
  return [
    windowedMarkdown({
      base: markdownLanguage,
      codeLanguages: matchCodeLanguage,
      extensions: createBasaltGrammar(),
    }),
    BASE_EDITOR_THEME,
    EditorView.lineWrapping,
    history(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    codeSyntaxHighlightingExtension(),
    ...LIVE_PREVIEW_THEME,
    ...livePreviewPlugin,
    TASK_CHECKBOX_THEME,
    editorSettingsExtensions(settings),
  ];
}
