/**
 * `ui-primitives.smoke` — skeleton gate for the UI primitive surfaces an
 * agent can reach today through the catalog.
 *
 *   bun run agent:dev --replace
 *   bun run agent:run scripts/agent/scenarios/ui-primitives-smoke.ts
 *   bun run agent:stop -- --force
 *
 * The registry answers, `app_state` and `ui_state` respond, and one overlay
 * (the Quick Switcher) opens through its catalog tool and is reported back
 * by `ui_state`. Later tickets append one case per primitive surface here:
 * open the surface through its tool, assert it in `ui_state` (and
 * `layout_audit` where the surface is registered), then close it again.
 */
import { check, report, waitFor } from "../checks";
import { session } from "../session";

interface AppStatePayload {
  panes: number;
  leaves: unknown[];
}

interface QuickSwitcherPayload {
  open: boolean;
  query: string;
}

interface UiStatePayload {
  quickSwitcher: { open: boolean; query: string; results: number; loading: boolean };
  commandPalette: { open: boolean };
  settings: { open: boolean; section: string | null };
  docks: {
    left: { open: boolean; width: number; activeView: string | null };
    right: { open: boolean; width: number; activeView: string | null };
  };
  contextMenuOpen: boolean;
  openDialogCount: number;
  activeElement: { tag: string; ariaLabel: string | null } | null;
}

const started = Date.now();
const api = await session();

let openedSwitcher = false;
try {
  const toolNames = api.info.tools.map((tool) => tool.name);
  const required = ["app_state", "ui_state", "quick_switcher"];
  check(
    "registry exposes the primitive-smoke tools",
    required.every((name) => toolNames.includes(name)),
    `missing: ${required.filter((name) => !toolNames.includes(name)).join(", ")}`,
  );

  const app = await api.call<AppStatePayload>("app_state");
  check(
    "app_state responds with the workspace shape",
    typeof app.panes === "number" && Array.isArray(app.leaves),
    JSON.stringify({ panes: app.panes, leaves: Array.isArray(app.leaves) ? app.leaves.length : null }),
  );

  const before = await api.call<UiStatePayload>("ui_state");
  check(
    "ui_state responds with overlay and dock fields",
    typeof before.quickSwitcher?.open === "boolean" &&
      typeof before.commandPalette?.open === "boolean" &&
      typeof before.settings?.open === "boolean" &&
      typeof before.docks?.left?.open === "boolean" &&
      typeof before.openDialogCount === "number",
    JSON.stringify({
      quickSwitcher: before.quickSwitcher?.open,
      commandPalette: before.commandPalette?.open,
      settings: before.settings?.open,
      openDialogCount: before.openDialogCount,
    }),
  );

  openedSwitcher = true;
  const opened = await api.call<QuickSwitcherPayload>("quick_switcher", { open: true });
  check("quick_switcher reports open", opened.open === true, JSON.stringify(opened));

  await waitFor(
    "quick switcher reported open by ui_state",
    () => api.call<UiStatePayload>("ui_state"),
    (state) => state.quickSwitcher.open === true && state.openDialogCount >= 1,
    { timeoutMs: 5_000 },
  );
} catch (error) {
  check(
    "primitive-smoke flow completed",
    false,
    error instanceof Error ? error.message : String(error),
  );
} finally {
  if (openedSwitcher) {
    await api.call<QuickSwitcherPayload>("quick_switcher", { open: false }).catch(() => undefined);
  }
}

if (openedSwitcher) {
  try {
    const closed = await waitFor(
      "quick switcher reported closed by ui_state",
      () => api.call<UiStatePayload>("ui_state"),
      (state) => state.quickSwitcher.open === false,
      { timeoutMs: 5_000 },
    );
    check(
      "ui_state reports the quick switcher closed again",
      closed.quickSwitcher.open === false,
      JSON.stringify(closed.quickSwitcher),
    );
  } catch (error) {
    check(
      "quick switcher close reported by ui_state",
      false,
      error instanceof Error ? error.message : String(error),
    );
  }
}

// Settings surface: toggles, inputs, and SettingSlider render here, but no
// catalog tool reads or activates a control by name, so this case asserts
// open/close only and the jsdom interface tests carry the toggle and
// slider keyboard semantics.
let openedSettings = false;
try {
  const toolNames = api.info.tools.map((tool) => tool.name);
  check(
    "registry exposes command_execute for the settings case",
    toolNames.includes("command_execute"),
    `missing: command_execute`,
  );
  await api.call("command_execute", { id: "app:open-settings" });
  openedSettings = true;
  const opened = await waitFor(
    "settings reported open by ui_state",
    () => api.call<UiStatePayload>("ui_state"),
    (state) => state.settings.open === true,
    { timeoutMs: 5_000 },
  );
  check(
    "ui_state reports settings open (SettingSlider surface)",
    opened.settings.open === true,
    JSON.stringify(opened.settings),
  );
} catch (error) {
  check(
    "settings case completed",
    false,
    error instanceof Error ? error.message : String(error),
  );
} finally {
  if (openedSettings) {
    for (const type of ["keyDown", "keyUp"]) {
      await api.cdp
        .send("Input.dispatchKeyEvent", {
          type,
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27,
        })
        .catch(() => undefined);
    }
  }
}

if (openedSettings) {
  try {
    const closed = await waitFor(
      "settings reported closed by ui_state",
      () => api.call<UiStatePayload>("ui_state"),
      (state) => state.settings.open === false,
      { timeoutMs: 5_000 },
    );
    check(
      "ui_state reports settings closed again",
      closed.settings.open === false,
      JSON.stringify(closed.settings),
    );
  } catch (error) {
    check(
      "settings close reported by ui_state",
      false,
      error instanceof Error ? error.message : String(error),
    );
  }
}

// Accordion (graph controls), slider keyboard, and tabs (assets, calendar)
// have no honest catalog path today: their semantics ride on the jsdom
// interface tests in packages/ui, and their visuals on screenshots.
//
// Per-primitive cases append here: dialog, menu, popover, picker, ribbon,
// dock, tab strip, file tree, and calendar. Each case opens its surface
// through a catalog tool, asserts the surface in ui_state (or
// layout_audit), and closes it before the next case runs.

process.exitCode = report("ui-primitives.smoke", Date.now() - started);
