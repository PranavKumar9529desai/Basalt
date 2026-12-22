import type { Workspace } from "./Workspace";

export function activeNoteKey(ws: Workspace): string | null {
  const leaf = ws.mostRecentNavigationLeaf ?? ws.activeLeaf;
  if (!leaf || !ws.isNavigationView(leaf.viewType)) return null;
  const path = leaf.state.path;
  if (
    typeof path !== "string" ||
    path.length === 0 ||
    path.startsWith("view://") ||
    path.startsWith("folder://")
  ) {
    return null;
  }
  const title =
    typeof leaf.state.title === "string" && leaf.state.title.length > 0
      ? leaf.state.title
      : leaf.getTitle();
  return `${path}\u0000${title}`;
}

export function activeNoteOf(
  ws: Workspace,
): { path: string; name: string } | null {
  const key = activeNoteKey(ws);
  if (!key) return null;
  const separator = key.indexOf("\u0000");
  return {
    path: key.slice(0, separator),
    name: key.slice(separator + 1),
  };
}
