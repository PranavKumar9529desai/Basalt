/**
 * @workspace/commands/pure — React-free command services, declarations,
 * validation, menu tree, and recents/pins state.
 */
export {
  CommandService,
  createCommandService,
  type CommandServiceOptions,
} from "./service";
export { default as COMMANDS } from "./commands.json";
export {
  COMMAND_IDS,
  isCommandId,
  type CommandId,
} from "./command-ids.generated";
export {
  commandDeclaration,
  declareCommands,
  defineCommand,
  defineCommands,
  InvalidCommandDeclarationsError,
  type CommandDeclaration,
  type CommandDeclarationServices,
  type CommandKeybinding,
  type CommandKeybindingPort,
  type DeclareCommandsOptions,
} from "./declaration";
export {
  declarationKeybindings,
  validateCommandDeclarations,
  type CommandDiagnostic,
  type CommandDiagnosticCode,
  type CommandValidationInput,
} from "./validation";
export type {
  Command,
  CommandContextMenuConfig,
  CommandContextMenuGroup,
  CommandMetadata,
  CommandPaletteOption,
  CommandPaletteStep,
  ContextSubmenuDefinition,
  MenuItemNode,
  RankedCommand,
} from "./types";
export { buildContextMenuTree } from "./menu";
export { REQUIRED_DEFAULT_KEYBINDINGS } from "./default-keybindings";
export { fuzzyMatch, type FuzzyMatchResult } from "@workspace/utils/pure";
export {
  clearRecentCommands,
  createRecentCommandsStore,
  getRecentCommands,
  normalizeRecentCommands,
  recordRecentCommand,
  setRecentCommands,
  setRecentStorageAdapter,
  subscribeRecentCommands,
  type RecentChangeListener,
  type RecentCommandsStore,
  type RecentStorageAdapter,
} from "./recents";
export {
  clearPinnedCommands,
  createPinnedCommandsStore,
  getPinnedCommands,
  isPinnedCommand,
  setPinnedCommands,
  setPinnedStorageAdapter,
  subscribePinnedCommands,
  togglePinnedCommand,
  type PinChangeListener,
  type PinnedCommandsStore,
  type PinnedStorageAdapter,
} from "./pinned";
