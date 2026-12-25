import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import type { SearchController } from "./searchController";

export function searchCommandDeclarations(
  getSearch?: () => SearchController | null | undefined,
): CommandDeclaration[] {
  return [
    commandDeclaration("search:open", {
      available: () => Boolean(getSearch?.()),
      action: (query?: unknown) => {
        const search = getSearch?.();
        if (!search) return;
        if (typeof query === "string" && query.trim()) {
          void search.getState().openSearchWithQuery(query.trim());
        } else {
          search.getState().openSearch();
        }
      },
      defaultKeybinding: "CmdOrCtrl+Shift+F",
    }),
    commandDeclaration("switcher:open", {
      available: () => Boolean(getSearch?.()),
      action: () => {
        const search = getSearch?.();
        if (!search) return;
        search.getState().openSwitcher();
      },
      defaultKeybinding: "CmdOrCtrl+O",
    }),
  ];
}
