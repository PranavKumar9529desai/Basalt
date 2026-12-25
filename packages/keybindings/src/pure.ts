/**
 * @workspace/keybindings/pure — React-free keybinding services, parsing,
 * matching, scopes, contribution registration, and formatting.
 */
export {
  KeybindingService,
  createKeybindingService,
  type KeybindingServiceOptions,
} from "./keybinding-service";
export { ContextKey } from "./context-keys";
export { createCommandDeclarationServices } from "./command-declaration-services";
export {
  createCommandContributionHost,
  CommandContributionCollisionError,
  CommandContributionHost,
  type CommandContributionHostOptions,
  featureOwnerId,
} from "./command-contribution";
export type {
  ContextValue,
  Hotkey,
  HotkeyFileEntry,
  HotkeyPersistence,
  Keybinding,
  ParsedHotkey,
  WhenContext,
} from "./types";
export { parseHotkey } from "./hotkey-parser";
export {
  isAltGraphActive,
  isEditorTextFocused,
  isInputFocused,
  matchesHotkey,
  shouldIgnoreKeyboardEvent,
} from "./matcher";
export {
  Scope,
  ScopeManager,
  createScopeManager,
  type ScopeKeyHandler,
} from "./scope";
export { formatHotkey } from "./formatter";
export { parseWhen, type WhenEvaluator } from "./when-parser";
