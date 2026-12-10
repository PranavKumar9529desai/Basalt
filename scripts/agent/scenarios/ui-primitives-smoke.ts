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
    (state) => state.settings.open === true && state.openDialogCount >= 1,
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

// ScrollArea: the settings content column renders inside the ScrollArea
// adapter, so opening settings through the catalog exercises its viewport in
// the real app. Viewport-ref and scrollbar-part semantics ride on the jsdom
// interface tests in packages/ui; this case asserts the surface opens with a
// section mounted and closes again.
let openedSettingsScrollArea = false;
try {
  await api.call("command_execute", { id: "app:open-settings" });
  openedSettingsScrollArea = true;
  const opened = await waitFor(
    "settings reported open for the ScrollArea case",
    () => api.call<UiStatePayload>("ui_state"),
    (state) => state.settings.open === true && state.openDialogCount >= 1,
    { timeoutMs: 5_000 },
  );
  check(
    "ui_state reports settings open with a section (ScrollArea surface)",
    opened.settings.open === true && typeof opened.settings.section === "string",
    JSON.stringify(opened.settings),
  );
} catch (error) {
  check(
    "ScrollArea settings case completed",
    false,
    error instanceof Error ? error.message : String(error),
  );
} finally {
  if (openedSettingsScrollArea) {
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

if (openedSettingsScrollArea) {
  try {
    const closed = await waitFor(
      "settings reported closed after the ScrollArea case",
      () => api.call<UiStatePayload>("ui_state"),
      (state) => state.settings.open === false,
      { timeoutMs: 5_000 },
    );
    check(
      "ui_state reports settings closed again (ScrollArea surface)",
      closed.settings.open === false,
      JSON.stringify(closed.settings),
    );
  } catch (error) {
    check(
      "ScrollArea settings close reported by ui_state",
      false,
      error instanceof Error ? error.message : String(error),
    );
  }
}

// Menu: the editor context menu opens through its catalog tool, is reported
// by ui_state, and closes on Escape. Dropdown triggers have no catalog tool
// that presses them by name, so dropdown keyboard, checkbox/radio stay-open,
// and submenu semantics ride on the jsdom interface tests for the menu
// adapters in packages/ui, and nested trigger composition on the vault
// profile and dock strip surfaces in the main-window screenshot.

interface EditorStatePayload {
  path: string | null;
  hasEditor: boolean;
}

interface ContextMenuOpenPayload {
  path: string;
  selection: { from: number; to: number; text: string };
  handled: boolean;
  point: { x: number; y: number };
}

let openedMenu = false;
let seededMenuFixture = false;
try {
  const toolNames = api.info.tools.map((tool) => tool.name);
  const requiredTools = ["context_menu_open", "vault_fixture"];
  check(
    "registry exposes the menu-case tools",
    requiredTools.every((name) => toolNames.includes(name)),
    `missing: ${requiredTools.filter((name) => !toolNames.includes(name)).join(", ")}`,
  );

  const seeded = await api.call<{ path: string }>("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "menu-smoke-probe",
    content: "# Menu smoke\n\nSeeded evidence line for the context menu.\n",
    open: true,
  });
  seededMenuFixture = true;

  await waitFor(
    "fixture editor mounted for the menu case",
    () => api.call<EditorStatePayload>("editor_state"),
    (state) => state.path === seeded.path && state.hasEditor,
    { timeoutMs: 8_000 },
  );

  const opened = await api.call<ContextMenuOpenPayload>("context_menu_open", {
    path: seeded.path,
    selectWord: true,
  });
  openedMenu = opened.handled;
  check(
    "context_menu_open reports the editor handler ran",
    opened.handled === true,
    JSON.stringify(opened),
  );

  const openedState = await waitFor(
    "context menu reported open by ui_state",
    () => api.call<UiStatePayload>("ui_state"),
    (state) => state.contextMenuOpen === true,
    { timeoutMs: 5_000 },
  );
  check(
    "ui_state reports the context menu open (Menu surface)",
    openedState.contextMenuOpen === true,
    JSON.stringify(openedState.contextMenuOpen),
  );
} catch (error) {
  check(
    "menu case completed",
    false,
    error instanceof Error ? error.message : String(error),
  );
} finally {
  if (openedMenu) {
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

if (openedMenu) {
  try {
    const closed = await waitFor(
      "context menu reported closed by ui_state",
      () => api.call<UiStatePayload>("ui_state"),
      (state) => state.contextMenuOpen === false,
      { timeoutMs: 5_000 },
    );
    check(
      "ui_state reports the context menu closed again",
      closed.contextMenuOpen === false,
      JSON.stringify(closed.contextMenuOpen),
    );
  } catch (error) {
    check(
      "context menu close reported by ui_state",
      false,
      error instanceof Error ? error.message : String(error),
    );
  }
}

if (seededMenuFixture) {
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

// Dialog: settings renders through the Dialog adapter, so open it through
// its command, assert the dialog role in ui_state's dialog count, and close
// with a single Escape — the settings scope traps Escape, so one press must
// close settings without touching anything behind it.
let openedSettingsDialog = false;
try {
  await api.call("command_execute", { id: "app:open-settings" });
  openedSettingsDialog = true;
  const opened = await waitFor(
    "settings reported open as a dialog",
    () => api.call<UiStatePayload>("ui_state"),
    (state) => state.settings.open === true && state.openDialogCount >= 1,
    { timeoutMs: 5_000 },
  );
  check(
    "ui_state reports settings open with a dialog mounted (Dialog surface)",
    opened.settings.open === true && opened.openDialogCount >= 1,
    JSON.stringify({
      settings: opened.settings,
      openDialogCount: opened.openDialogCount,
    }),
  );
} catch (error) {
  check(
    "Dialog settings case completed",
    false,
    error instanceof Error ? error.message : String(error),
  );
} finally {
  if (openedSettingsDialog) {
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

if (openedSettingsDialog) {
  try {
    const closed = await waitFor(
      "settings reported closed after the Dialog case",
      () => api.call<UiStatePayload>("ui_state"),
      (state) => state.settings.open === false,
      { timeoutMs: 5_000 },
    );
    check(
      "ui_state reports settings closed after one Escape (Dialog surface)",
      closed.settings.open === false,
      JSON.stringify(closed.settings),
    );
  } catch (error) {
    check(
      "Dialog settings close reported by ui_state",
      false,
      error instanceof Error ? error.message : String(error),
    );
  }
}

// Calendar (right dock) has no catalog tool that opens the dock view or
// presses a day by name, so its keyboard/pointer selection semantics ride on
// the jsdom interface tests for the Calendar adapter in packages/ui, and its
// visuals on the settings/calendar screenshots taken alongside this smoke.

// Tooltip has no catalog tool that hovers or focuses a trigger by name or
// reads tooltip open state, so its focus/blur, Escape, and render-composition
// semantics ride on the jsdom interface tests for the Tooltip adapter in
// packages/ui, and its visuals on the main-window screenshot (ribbon and
// dock chrome carry tooltips) taken alongside this smoke.

// Accordion (graph controls), slider keyboard, and tabs (assets, calendar)
// have no honest catalog path today: their semantics ride on the jsdom
// interface tests in packages/ui, and their visuals on screenshots.

// Select: the settings cases above mount the SettingDropdown surface, but
// no catalog tool presses a select trigger by name or reads listbox state,
// so open, arrow/typeahead highlight, Enter/Escape, focus-return, disabled
// skip, and the property editor's Tab-commit semantics ride on the jsdom
// interface tests for the Select adapter in packages/ui, and its visuals
// on the settings screenshot taken alongside this smoke.
//
// Popover has no honest catalog path today: the tab overflow menu needs an
// overflowing tab strip, and no catalog tool presses a popover trigger by
// name or reads popover open state, so its open, Escape, outside-press,
// focus-return, render-composition and escape-key reason semantics ride on
// the jsdom interface tests for the Popover adapter in packages/ui, and its
// visuals on the main-window screenshot taken alongside this smoke.
//
// Per-primitive cases append here: popover, picker, ribbon,
// dock, tab strip, file tree, and calendar. Each case opens its surface
// through a catalog tool, asserts the surface in ui_state (or
// layout_audit), and closes it before the next case runs.

process.exitCode = report("ui-primitives.smoke", Date.now() - started);
