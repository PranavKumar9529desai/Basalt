export { CommandService, commandService } from "./service";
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
export { resolveIcon } from "@workspace/ui/components/icons";
export { REQUIRED_DEFAULT_KEYBINDINGS } from "./default-keybindings";
export { fuzzyMatch, type FuzzyMatchResult } from "@workspace/utils";
export {
  clearRecentCommands,
  getRecentCommands,
  normalizeRecentCommands,
  recordRecentCommand,
  setRecentCommands,
  setRecentStorageAdapter,
  subscribeRecentCommands,
  useRecentCommands,
  type RecentChangeListener,
  type RecentStorageAdapter,
} from "./recents";
export {
  clearPinnedCommands,
  getPinnedCommands,
  isPinnedCommand,
  setPinnedCommands,
  setPinnedStorageAdapter,
  subscribePinnedCommands,
  togglePinnedCommand,
  usePinnedCommands,
  type PinChangeListener,
  type PinnedStorageAdapter,
} from "./pinned";
