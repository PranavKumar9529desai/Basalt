import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";

async function getSearchStore() {
  // oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): keep search store/ui out of static boot graph
  return (await import("../store")).useSearchStore;
}

export function searchCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("search:open", {
      available: () => true,
      action: (query?: unknown) => {
        void getSearchStore().then((useSearchStore) => {
          if (typeof query === "string" && query.trim()) {
            void useSearchStore.getState().openSearchWithQuery(query.trim());
          } else {
            useSearchStore.getState().openSearch();
          }
        });
      },
      defaultKeybinding: "CmdOrCtrl+Shift+F",
    }),
    commandDeclaration("switcher:open", {
      available: () => true,
      action: () => {
        void getSearchStore().then((useSearchStore) => {
          useSearchStore.getState().openSwitcher();
        });
      },
      defaultKeybinding: "CmdOrCtrl+O",
    }),
  ];
}
