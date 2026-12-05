/**
 * Audit primary workspace and overlay surfaces for horizontal overflow, bleed,
 * zero-size controls, and overlapping rows in a single round trip.
 *
 *   bun run agent:run scripts/agent/scenarios/surface-layout-audit.ts
 */
import { check, report, waitFor } from "../checks";
import { session } from "../session";

interface LayoutAuditPayload {
  surface: string;
  mounted: boolean;
  ok: boolean;
  counts: {
    horizontalOverflow: number;
    clippedBleed: number;
    zeroSizeInteractive: number;
    overlappingSiblings: number;
    rows: number;
    wrappedRows: number;
    truncatedRows: number;
  };
  horizontalOverflow: unknown[];
  clippedBleed: unknown[];
  zeroSizeInteractive: unknown[];
  overlappingSiblings: unknown[];
}

interface UiStatePayload {
  quickSwitcher: { open: boolean };
  commandPalette: { open: boolean };
  settings: { open: boolean };
}

const started = Date.now();
const api = await session();

async function auditAndAssert(surface: string, waitMount = false): Promise<void> {
  const audit = waitMount
    ? await waitFor(
        `${surface} mounted`,
        () => api.call<LayoutAuditPayload>("layout_audit", { surface }),
        (a) => a.mounted,
        { timeoutMs: 5_000 },
      )
    : await api.call<LayoutAuditPayload>("layout_audit", { surface });
  check(`${surface}: mounted`, audit.mounted === true, JSON.stringify(audit));
  check(
    `${surface}: zero horizontal overflow`,
    audit.counts.horizontalOverflow === 0,
    JSON.stringify(audit.horizontalOverflow),
  );
  check(
    `${surface}: zero clipped bleed`,
    audit.counts.clippedBleed === 0,
    JSON.stringify(audit.clippedBleed),
  );
  check(
    `${surface}: zero zero-size controls`,
    audit.counts.zeroSizeInteractive === 0,
    JSON.stringify(audit.zeroSizeInteractive),
  );
  check(
    `${surface}: zero overlapping rows`,
    audit.counts.overlappingSiblings === 0,
    JSON.stringify(audit.overlappingSiblings),
  );
}

try {
  await auditAndAssert("workspace");
  await auditAndAssert("tab-bar");

  await api.call("quick_switcher", { open: true });
  await auditAndAssert("quick-switcher", true);
  await api.call("quick_switcher", { open: false });

  await api.call("command_palette", { open: true });
  await auditAndAssert("command-palette", true);
  await api.call("command_palette", { open: false });

  await api.call("command_execute", { id: "app:open-settings" });
  await auditAndAssert("settings", true);
} finally {
  // Close settings or any remaining modal via Escape if still open.
  const ui = await api.call<UiStatePayload>("ui_state").catch(() => null);
  if (ui?.quickSwitcher.open) {
    await api.call("quick_switcher", { open: false }).catch(() => undefined);
  }
  if (ui?.commandPalette.open) {
    await api.call("command_palette", { open: false }).catch(() => undefined);
  }
  if (ui?.settings.open) {
    for (const type of ["keyDown", "keyUp"]) {
      await api.cdp.send("Input.dispatchKeyEvent", {
        type,
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
    }
  }
}

process.exitCode = report("surface.layout-audit", Date.now() - started);
