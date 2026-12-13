import type { ViewProps } from "@workspace/views";

export function tabHistoryFlags(tab: ViewProps["tab"]): {
  canGoBack?: boolean;
  canGoForward?: boolean;
} {
  if (typeof tab.historyIndex !== "number") return {};
  const history = "history" in tab && Array.isArray(tab.history) ? tab.history : undefined;
  return {
    canGoBack: tab.historyIndex > 0,
    canGoForward: history ? tab.historyIndex < history.length - 1 : undefined,
  };
}
