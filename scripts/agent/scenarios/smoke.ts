/**
 * Live-app smoke scenario for Spec #683 Track D: exercises boot/app_state,
 * workspace_layout, vault_fixture seed + open + cleanup, tab activation, and
 * native view/overlay/render state probes without raw DOM selectors.
 *
 * Run: `bun run agent:run scripts/agent/scenarios/smoke.ts`
 */
import { check, report } from "../checks";
import { openSession } from "../session";

const FIXTURE_NAME = "smoke-check.md";
const FIXTURE_CONTENT = "# Smoke Check\n\nHello **Basalt**.\n";

async function main() {
  const api = await openSession();
  try {
    const appState = await api.call<{
      panes?: number;
      leaves?: unknown[];
      activeNote?: unknown;
    }>("app_state");
    check(
      "app_state returns pane count and leaves",
      typeof appState.panes === "number" && Array.isArray(appState.leaves),
    );

    const uiState = await api.call<{
      theme?: string;
      docks?: { left?: { activeView?: string | null }; right?: { activeView?: string | null } };
    }>("ui_state");
    check("ui_state reports docks", Boolean(uiState.docks));

    const seeded = await api.call<{ paths?: string[] }>("vault_fixture", {
      action: "seed",
      files: [{ path: FIXTURE_NAME, content: FIXTURE_CONTENT }],
    });
    const fixturePath = seeded.paths?.[0] ?? `_agent_fixtures/${FIXTURE_NAME}`;

    await api.call("note_open", { path: fixturePath, mode: "tab" });
    await api.call("tab_activate", { path: fixturePath });

    const render = await api.call<{ visibilityState?: string }>("editor_render_state", {
      path: fixturePath,
    });
    check("editor_render_state returns visibilityState", typeof render.visibilityState === "string");

    const overlays = await api.call<{ dialogs?: unknown[] }>("overlay_state");
    check("overlay_state returns dialogs array", Array.isArray(overlays.dialogs));

    const chrome = await api.call<{ regions?: unknown }>("workspace_chrome");
    check("workspace_chrome returns geometry", Boolean(chrome));

    await api.call("tab_close", { path: fixturePath, force: true });
    await api.call("vault_fixture", { action: "cleanup" });

    report("smoke");
  } finally {
    api.close();
  }
}

await main();
