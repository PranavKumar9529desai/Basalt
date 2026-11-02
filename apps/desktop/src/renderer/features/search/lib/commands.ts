import { commandService } from "@workspace/commands";
import { useSearchStore } from "../store";

commandService.registerCommand(
  "search:open",
  (query?: unknown) => {
    if (typeof query === "string" && query.trim()) {
      void useSearchStore.getState().openSearchWithQuery(query.trim());
    } else {
      useSearchStore.getState().openSearch();
    }
  },
);
commandService.registerCommand(
  "switcher:open",
  useSearchStore.getState().openSwitcher,
);
