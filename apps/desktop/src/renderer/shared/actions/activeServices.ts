import type { CommandService } from "@workspace/commands/pure";
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { ClipboardService } from "../services/clipboardService";
import { getActiveBasaltHost } from "../session/hostRef";
import { getAppRuntime } from "./appRuntimeRef";

/** Active host-owned (or standalone runtime-owned) command service. */
export function getActiveCommands(): CommandService | undefined {
  return (
    getActiveBasaltHost()?.commands ??
    (getAppRuntime()?.app.commands as CommandService | undefined)
  );
}

/** Active host-owned (or standalone runtime-owned) keybinding service. */
export function getActiveKeymap(): KeybindingService | undefined {
  return (
    getActiveBasaltHost()?.keymap ??
    (getAppRuntime()?.app.keymap as KeybindingService | undefined)
  );
}

/** Active host-owned (or standalone runtime-owned) clipboard service. */
export function getActiveClipboard(): ClipboardService | undefined {
  return (
    getActiveBasaltHost()?.clipboard ??
    (getAppRuntime()?.app.clipboard as ClipboardService | undefined)
  );
}
