import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { basenameWithoutMd } from "@workspace/utils";
import { getAppRuntime } from "../actions/appRuntimeRef";
import {
  adjacentTabs,
  applyWorkspacePreset,
  leafPath,
  leafTitle,
} from "../actions/workspaceLeaves";

function workspace() {
  return getAppRuntime()?.workspace ?? null;
}

/**
 * Apply one history entry (back or forward) to the leaf. Title handling is
 * symmetric in both directions: the entry's own title wins, else the title
 * derived from the restored state — rather than the stale explicit title from
 * the note being left.
 */
function applyHistoryEntry(
  active: NonNullable<ReturnType<typeof workspace>>["activeLeaf"],
  entry: Record<string, unknown>,
): void {
  if (!active) return;
  const entryTitle = entry.title;
  const entryPath = entry.path;
  const derivedTitle =
    typeof entryTitle === "string" && entryTitle.length > 0
      ? entryTitle
      : typeof entryPath === "string" && entryPath.length > 0
        ? basenameWithoutMd(entryPath)
        : null;
  active.setViewState(
    {
      state: {
        ...active.state,
        ...entry,
        // An entry without its own title would otherwise inherit the
        // outgoing note's stale `state.title` through the spread above.
        ...(derivedTitle ? { title: derivedTitle } : {}),
        historyIndex: active.history.index,
      },
    },
    { pushHistory: false },
  );
  if (derivedTitle) {
    active.setTitle(derivedTitle);
  } else if (leafPath(active)) {
    active.setTitle(leafTitle(active));
  }
}

export function workspaceLayoutDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [];
  for (const direction of ["left", "right", "up", "down"] as const) {
    declarations.push(
      commandDeclaration(
        `pane:focus-${direction}` as CommandDeclaration["id"],
        {
          available: () => {
            const ws = workspace();
            return Boolean(
              ws?.activeLeaf &&
              adjacentTabs(ws, ws.activeLeaf, direction) !== null,
            );
          },
          action: () => {
            const ws = workspace();
            if (!ws?.activeLeaf) return;
            const target = adjacentTabs(ws, ws.activeLeaf, direction);
            const leaf = target?.getActiveLeaf() ?? target?.leaves[0] ?? null;
            if (leaf) ws.setActiveLeaf(leaf);
          },
        },
      ),
      commandDeclaration(
        `tabs:move-to-pane-${direction}` as CommandDeclaration["id"],
        {
          available: () => {
            const ws = workspace();
            return Boolean(
              ws?.activeLeaf &&
              adjacentTabs(ws, ws.activeLeaf, direction) !== null,
            );
          },
          action: () => {
            const ws = workspace();
            if (!ws?.activeLeaf) return;
            const target = adjacentTabs(ws, ws.activeLeaf, direction);
            if (target) ws.moveLeaf(ws.activeLeaf, target);
          },
        },
      ),
    );
  }

  declarations.push(
    commandDeclaration("tabs:navigate-back", {
      available: () => workspace()?.activeLeaf?.history.canGoBack() ?? false,
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (!ws || !active || !active.history.canGoBack()) return;
        const entry = active.history.back();
        if (entry) applyHistoryEntry(active, entry);
      },
      defaultBindings: [
        { key: "Alt+ArrowLeft", when: "!editorFocused" },
        { key: "CmdOrCtrl+[", when: "!editorFocused" },
        { key: "CmdOrCtrl+Alt+ArrowLeft" },
      ],
    }),
    commandDeclaration("tabs:navigate-forward", {
      available: () => workspace()?.activeLeaf?.history.canGoForward() ?? false,
      action: () => {
        const ws = workspace();
        const active = ws?.activeLeaf ?? null;
        if (!ws || !active || !active.history.canGoForward()) return;
        const entry = active.history.forward();
        if (entry) applyHistoryEntry(active, entry);
      },
      defaultBindings: [
        { key: "Alt+ArrowRight", when: "!editorFocused" },
        { key: "CmdOrCtrl+]", when: "!editorFocused" },
        { key: "CmdOrCtrl+Alt+ArrowRight" },
      ],
    }),
    commandDeclaration("workspace:preset-default", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) applyWorkspacePreset(ws, "default");
      },
    }),
    commandDeclaration("workspace:preset-writing", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) applyWorkspacePreset(ws, "writing");
      },
    }),
    commandDeclaration("workspace:preset-review", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) applyWorkspacePreset(ws, "review");
      },
    }),
    commandDeclaration("workspace:preset-split", {
      available: () => true,
      action: () => {
        const ws = workspace();
        if (ws) applyWorkspacePreset(ws, "split");
      },
    }),
  );

  return declarations;
}
