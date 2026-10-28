export { CommandService, commandService } from "./service";
export type {
  Command,
  CommandContextMenuConfig,
  CommandContextMenuGroup,
  CommandMetadata,
  CommandPaletteOption,
  CommandPaletteStep,
  RankedCommand,
} from "./types";
export { resolveIcon } from "./icons";
export { fuzzyMatch, type FuzzyMatchResult } from "./fuzzy";
export { clearRecentCommands, getRecentCommands, recordRecentCommand } from "./recents";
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
