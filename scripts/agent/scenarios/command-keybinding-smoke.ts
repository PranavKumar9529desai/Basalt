/**
 * `command-keybinding.smoke` — assert the documented palette shortcut reaches
 * the command registry on a live instance, from a real keyboard event.
 *
 *   bun run agent:run scripts/agent/scenarios/command-keybinding-smoke.ts
 */
import { check, report } from "../checks";
import { session } from "../session";

const started = Date.now();
const api = await session();

const platform = await api.cdp.evaluate<string>("navigator.platform");
const modifier = /Mac/i.test(platform) ? 4 : 2;
const keyEvent = {
  key: "p",
  code: "KeyP",
  windowsVirtualKeyCode: 80,
  modifiers: modifier,
} as const;

await api.cdp.send("Page.bringToFront");
await api.cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
await api.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...keyEvent });
await api.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...keyEvent });

const open = await api.cdp.evaluate<boolean>(
  `Boolean(document.querySelector('input[aria-controls="command-palette-results"]'))`,
);
check("Cmd/Ctrl+P opens the command palette", open, String(open));

await api.cdp.send("Input.dispatchKeyEvent", {
  type: "keyDown",
  key: "Escape",
  code: "Escape",
  windowsVirtualKeyCode: 27,
  modifiers: 0,
});
await api.cdp.send("Input.dispatchKeyEvent", {
  type: "keyUp",
  key: "Escape",
  code: "Escape",
  windowsVirtualKeyCode: 27,
  modifiers: 0,
});

process.exitCode = report("command-keybinding.smoke", Date.now() - started);
