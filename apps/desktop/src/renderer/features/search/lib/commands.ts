import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { useSearchStore } from "../store";

export function searchCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("search:open", {
      available: () => true,
      action: (query?: unknown) => {
        if (typeof query === "string" && query.trim()) {
          void useSearchStore.getState().openSearchWithQuery(query.trim());
        } else {
          useSearchStore.getState().openSearch();
        }
      },
      defaultKeybinding: "CmdOrCtrl+Shift+F",
    }),
    commandDeclaration("switcher:open", {
      available: () => true,
      action: useSearchStore.getState().openSwitcher,
      defaultKeybinding: "CmdOrCtrl+O",
    }),
  ];
}
