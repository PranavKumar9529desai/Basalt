export { KeybindingService, keybindingService } from "./keybinding-service";
export type { ContextValue, Hotkey, Keybinding, ParsedHotkey, WhenContext } from "./types";
export { parseHotkey } from "./hotkey-parser";
export { isMacUserAgent } from "@workspace/utils";
export {
  isAltGraphActive,
  isEditorTextFocused,
  isInputFocused,
  matchesHotkey,
  shouldIgnoreKeyboardEvent,
} from "./matcher";
export { Scope, ScopeManager, scopeManager, type ScopeKeyHandler } from "./scope";
export { formatHotkey } from "./formatter";
export { parseWhen, type WhenEvaluator } from "./when-parser";
export {
  KeybindingProvider,
  KeybindingListener,
  useKeybindingService,
} from "./react";
export {
  useKeybindingScope,
  type KeybindingScopeBindings,
  type KeybindingScopeOptions,
} from "./useKeybindingScope";
