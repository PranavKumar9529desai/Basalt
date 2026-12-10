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
 * by `ui_state`. The bridge case snapshots settings controls by name and
 * acts on a switch, slider and select through `ui_act`; the graph case
 * right-clicks a sampled node. Each case opens its surface through a tool,
 * asserts it, then closes it again.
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

interface UiComponentEntry {
  ref: string;
  component: string;
  label?: string;
  actions: string[];
  open?: boolean;
  buttons?: string[];
  [key: string]: unknown;
}

interface UiClampedPayload {
  items: UiComponentEntry[];
  total: number;
  truncated: boolean;
}

function entryByLabel(entries: UiComponentEntry[], label: string): UiComponentEntry | undefined {
  // Queries also return offPage entries for unmounted sections; acts only
  // resolve components actually on the page.
  return entries.find((entry) => entry.label === label && entry.offPage !== true);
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

// Settings surface: open/close here; the bridge case below reads and acts
// on the settings switch, slider and select by accessible name.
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
// by ui_state, and closes on Escape. Dropdown triggers press by name through
// ui_act (bridge case below); dropdown keyboard, checkbox/radio stay-open,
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

// Bridge: mounted settings controls read by accessible name through
// ui_snapshot / ui_query and act through ui_act, with state read back after
// each change. Deep keyboard semantics for calendar, tooltip, accordion,
// tabs, select listbox and popover ride on the jsdom interface tests for
// the adapters in packages/ui; their visuals ride on the screenshots taken
// alongside this smoke.

let openedSettingsBridge = false;
try {
  await api.call("command_execute", { id: "app:open-settings" });
  openedSettingsBridge = true;
  await waitFor(
    "settings reported open for the bridge case",
    () => api.call<UiStatePayload>("ui_state"),
    (state) => state.settings.open === true && state.openDialogCount >= 1,
    { timeoutMs: 5_000 },
  );

  const snapshot = await api.call<UiClampedPayload>("ui_snapshot", { limit: 50 });
  check(
    "ui_snapshot returns the clamped component list shape",
    Array.isArray(snapshot.items) &&
      snapshot.items.length <= 50 &&
      typeof snapshot.total === "number" &&
      typeof snapshot.truncated === "boolean",
    JSON.stringify({ items: snapshot.items?.length, total: snapshot.total }),
  );

  const search = await api.call<UiClampedPayload>("ui_query", { text: "Search settings" });
  check(
    "ui_query finds the settings search input by name",
    entryByLabel(search.items, "Search settings")?.component === "input",
    JSON.stringify(search.items),
  );

  // Switch: flip "Automatic updates", read it back, restore it. The
  // settings section persists across opens, so navigate to General when
  // the switch is not already mounted.
  const pollEntry = async (text: string, label: string, timeoutMs: number) => {
    try {
      const found = await waitFor(
        `${label} mounted for the bridge case`,
        () => api.call<UiClampedPayload>("ui_query", { text }),
        (payload) => entryByLabel(payload.items, label) !== undefined,
        { timeoutMs },
      );
      return entryByLabel(found.items, label);
    } catch {
      return undefined;
    }
  };
  if ((await pollEntry("Automatic updates", "Automatic updates", 5_000)) === undefined) {
    await pollEntry("General", "General", 15_000);
    await api.call("ui_act", { steps: [{ ref: "General", action: "press" }] });
    await pollEntry("Automatic updates", "Automatic updates", 15_000);
  }
  const beforeSwitch = await api.call<UiClampedPayload>("ui_query", { text: "Automatic updates" });
  const switchEntry = entryByLabel(beforeSwitch.items, "Automatic updates");
  const checkedBefore = switchEntry?.checked;
  check(
    "ui_query finds the named switch with checked state",
    switchEntry?.component === "switch" && typeof checkedBefore === "boolean",
    JSON.stringify(switchEntry),
  );
  if (switchEntry && typeof checkedBefore === "boolean") {
    await api.call("ui_act", {
      steps: [{ ref: "Automatic updates", action: "setChecked", args: [!checkedBefore] }],
    });
    const afterSwitch = await api.call<UiClampedPayload>("ui_query", { text: "Automatic updates" });
    check(
      "ui_act toggles the switch and ui_query reads the new checked state",
      entryByLabel(afterSwitch.items, "Automatic updates")?.checked === !checkedBefore,
      JSON.stringify(entryByLabel(afterSwitch.items, "Automatic updates")),
    );
    await api.call("ui_act", {
      steps: [{ ref: "Automatic updates", action: "setChecked", args: [checkedBefore] }],
    });
  }

  // Slider and select live in the Appearance section.
  if ((await pollEntry("Font size", "Font size", 3_000)) === undefined) {
    await pollEntry("Appearance", "Appearance", 15_000);
    await api.call("ui_act", { steps: [{ ref: "Appearance", action: "press" }] });
    await pollEntry("Font size", "Font size", 15_000);
  }

  const beforeSlider = await api.call<UiClampedPayload>("ui_query", { text: "Font size" });
  const sliderEntry = entryByLabel(beforeSlider.items, "Font size");
  const sliderValue = sliderEntry?.value;
  const sliderMax = typeof sliderEntry?.max === "number" ? sliderEntry.max : 24;
  const sliderStep = typeof sliderEntry?.step === "number" ? sliderEntry.step : 1;
  check(
    "ui_query finds the named slider with its value",
    sliderEntry?.component === "slider" && typeof sliderValue === "number",
    JSON.stringify(sliderEntry),
  );
  if (typeof sliderValue === "number") {
    const target = sliderValue + sliderStep <= sliderMax ? sliderValue + sliderStep : sliderValue - sliderStep;
    await api.call("ui_act", {
      steps: [{ ref: "Font size", action: "setValue", args: [target] }],
    });
    const afterSlider = await api.call<UiClampedPayload>("ui_query", { text: "Font size" });
    check(
      "ui_act sets the slider and ui_query reads the new value",
      entryByLabel(afterSlider.items, "Font size")?.value === target,
      JSON.stringify(entryByLabel(afterSlider.items, "Font size")),
    );
    await api.call("ui_act", {
      steps: [{ ref: "Font size", action: "setValue", args: [sliderValue] }],
    });
  }

  const beforeSelect = await api.call<UiClampedPayload>("ui_query", { text: "Graphics acceleration" });
  const selectEntry = entryByLabel(beforeSelect.items, "Graphics acceleration");
  const selectValue = selectEntry?.value;
  const selectItems = Array.isArray(selectEntry?.items)
    ? (selectEntry.items as Array<{ value: string; label: string }>)
    : [];
  const otherItem = selectItems.find((item) => item.value !== selectValue);
  check(
    "ui_query finds the named select with its choices",
    selectEntry?.component === "select" && otherItem !== undefined,
    JSON.stringify(selectEntry),
  );
  if (otherItem && typeof selectValue === "string") {
    await api.call("ui_act", {
      steps: [{ ref: "Graphics acceleration", action: "setValue", args: [otherItem.value] }],
    });
    const afterSelect = await api.call<UiClampedPayload>("ui_query", { text: "Graphics acceleration" });
    check(
      "ui_act sets the select and ui_query reads the new value",
      entryByLabel(afterSelect.items, "Graphics acceleration")?.value === otherItem.value,
      JSON.stringify(entryByLabel(afterSelect.items, "Graphics acceleration")),
    );
    await api.call("ui_act", {
      steps: [{ ref: "Graphics acceleration", action: "setValue", args: [selectValue] }],
    });
  }
} catch (error) {
  check(
    "bridge settings case completed",
    false,
    error instanceof Error ? error.message : String(error),
  );
} finally {
  if (openedSettingsBridge) {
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

if (openedSettingsBridge) {
  try {
    const closed = await waitFor(
      "settings reported closed after the bridge case",
      () => api.call<UiStatePayload>("ui_state"),
      (state) => state.settings.open === false,
      { timeoutMs: 5_000 },
    );
    check(
      "ui_state reports settings closed again (bridge surface)",
      closed.settings.open === false,
      JSON.stringify(closed.settings),
    );
  } catch (error) {
    check(
      "bridge settings close reported by ui_state",
      false,
      error instanceof Error ? error.message : String(error),
    );
  }
}

// Graph context menu: seed two linked notes, open the graph, right-click a
// sampled node at its screen position, assert the menu, Escape closes it.
interface GraphStatePayload {
  open: boolean;
  settled?: boolean;
  nodeCount?: number;
  view?: { placed?: boolean };
  sample?: Array<{ path: string; screenX: number; screenY: number }>;
}

let seededGraphFixtures = false;
let openedGraphMenu = false;
try {
  const seedA = await api.call<{ path: string }>("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "graph-menu-a",
    content: "# Graph menu A\n\nLink [[graph-menu-b]].\n",
    open: false,
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "graph-menu-b",
    content: "# Graph menu B\n\nBack [[graph-menu-a]].\n",
    open: false,
  });
  seededGraphFixtures = true;

  await api.cdp.send("Page.bringToFront").catch(() => undefined);
  await api.call("graph_open");
  await api.cdp.send("Page.bringToFront").catch(() => undefined);
  await waitFor(
    "seeded node present in the graph sample",
    () => api.call<GraphStatePayload>("graph_state", { paths: [seedA.path] }),
    (state) => state.open === true && (state.sample?.length ?? 0) > 0,
    { timeoutMs: 30_000 },
  );
  // Bring to front before the settle wait: occluded windows throttle rAF, so the simulation never settles.
  await api.cdp.send("Page.bringToFront").catch(() => undefined);
  await waitFor(
    "graph view placed for the menu case",
    () => api.call<GraphStatePayload>("graph_state", { sample: 1 }),
    (state) => state.open === true && state.view?.placed === true,
    { timeoutMs: 30_000 },
  );
  await api.call("graph_refit");

  let lastRect: { x: number; y: number; w: number; h: number } | undefined;
  let lastNode: { path: string; screenX: number; screenY: number } | undefined;
  for (let attempt = 0; attempt < 5 && !openedGraphMenu; attempt++) {
    const graphState = await api.call<GraphStatePayload>("graph_state", { sample: 300 });
    const canvases = await api.cdp.evaluate<Array<{ x: number; y: number; w: number; h: number }>>(
      `[...document.querySelectorAll('canvas')].map((c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })`,
    );
    const rect = canvases.find((r) => r.w > 200 && r.h > 200);
    const node = graphState.sample?.find(
      (n) =>
        rect !== undefined &&
        n.screenX > 10 &&
        n.screenY > 10 &&
        n.screenX < rect.w - 10 &&
        n.screenY < rect.h - 10,
    );
    lastRect = rect;
    lastNode = node;
    if (!rect || !node) continue;

    const x = rect.x + node.screenX;
    const y = rect.y + node.screenY;
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await api.cdp.send("Input.dispatchMouseEvent", {
        type,
        x,
        y,
        button: "right",
        clickCount: 1,
      });
    }
    let menuState = await waitFor(
      "graph context menu reported open by ui_state",
      () => api.call<UiStatePayload>("ui_state"),
      (state) => state.contextMenuOpen === true,
      { timeoutMs: 2_000 },
    ).catch(async () => api.call<UiStatePayload>("ui_state"));
    if (menuState.contextMenuOpen !== true) {
      // Synthetic CDP right buttons do not always raise contextmenu; dispatch
      // the DOM event the canvas handler listens to, as tag-color-shot does.
      await api.cdp.evaluate<void>(`(() => {
        const c = [...document.querySelectorAll('canvas')].find((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 200 && r.height > 200;
        });
        if (!c) return;
        c.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: ${x},
          clientY: ${y},
        }));
      })()`);
      menuState = await waitFor(
        "graph context menu reported open after the DOM event",
        () => api.call<UiStatePayload>("ui_state"),
        (state) => state.contextMenuOpen === true,
        { timeoutMs: 3_000 },
      ).catch(async () => api.call<UiStatePayload>("ui_state"));
    }
    openedGraphMenu = menuState.contextMenuOpen === true;
  }
  check(
    "a sampled graph node sits inside the canvas",
    lastRect !== undefined && lastNode !== undefined,
    JSON.stringify({ rect: lastRect, node: lastNode }),
  );
  check(
    "ui_state reports the graph context menu open (GraphContextMenu surface)",
    openedGraphMenu,
    JSON.stringify(openedGraphMenu),
  );

  if (openedGraphMenu) {
    // The bridge sees the anchor-opened graph menu as one open `menu`
    // component whose `buttons` list its items — the items themselves are
    // not individually addressable entries (ui_query by item label returns
    // the menu entry, not the item), so read the labels off the menu.
    const menuHits = await api.call<UiClampedPayload>("ui_query", {
      text: "Center in Graph",
    });
    const openMenu = menuHits.items.find(
      (entry) => entry.component === "menu" && entry.open === true,
    );
    const menuButtons = openMenu?.buttons ?? [];
    check(
      "graph menu lists node actions",
      menuButtons.includes("Open") && menuButtons.includes("Center in Graph"),
      JSON.stringify(openMenu ?? menuHits.items),
    );

    const focusTag = await api.cdp.evaluate<string | null>(
      `document.activeElement?.tagName ?? null`,
    );
    check(
      "focus rests on a real element while the menu is open",
      typeof focusTag === "string" && focusTag.length > 0,
      JSON.stringify(focusTag),
    );
  }
} catch (error) {
  check(
    "graph context menu case completed",
    false,
    error instanceof Error ? error.message : String(error),
  );
} finally {
  if (openedGraphMenu) {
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

if (openedGraphMenu) {
  try {
    const closed = await waitFor(
      "graph context menu reported closed by ui_state",
      () => api.call<UiStatePayload>("ui_state"),
      (state) => state.contextMenuOpen === false,
      { timeoutMs: 5_000 },
    );
    check(
      "ui_state reports the graph context menu closed again",
      closed.contextMenuOpen === false,
      JSON.stringify(closed.contextMenuOpen),
    );
  } catch (error) {
    check(
      "graph context menu close reported by ui_state",
      false,
      error instanceof Error ? error.message : String(error),
    );
  }
}

if (seededGraphFixtures) {
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("ui-primitives.smoke", Date.now() - started);
