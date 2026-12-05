/**
 * One-round-trip verification of Quick Switcher wrapping with no horizontal
 * scrollbar, using `vault_fixture`, `quick_switcher`, `layout_audit`, and
 * `captureSurface`.
 *
 *   bun run agent:run scripts/agent/scenarios/quick-switcher-wrap.ts [--out path.png]
 */
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureSurface } from "../screenshot";
import { session } from "../session";

interface UiStatePayload {
  quickSwitcher: {
    open: boolean;
    query: string;
    results: number;
    loading: boolean;
  };
}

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
  overlappingSiblings: unknown[];
}

const started = Date.now();
const api = await session();
const out = arg("out") || resolveArtifactPath("quick-switcher-wrap.png");

try {
  await api.cdp.send("Page.bringToFront").catch(() => undefined);

  const seeded = await api.call<{ path: string }>("vault_fixture", {
    action: "seed",
    preset: "long-filename",
  });
  check("long-filename fixture seeded", seeded.path.endsWith(".md"), seeded.path);

  await api.call("quick_switcher", {
    open: true,
    query: "superlongunbrokentoken",
  });

  const ui = await waitFor(
    "quick switcher populated with matching fixture",
    () => api.call<UiStatePayload>("ui_state"),
    (s) => s.quickSwitcher.open && !s.quickSwitcher.loading && s.quickSwitcher.results > 0,
    { timeoutMs: 5_000 },
  );
  check("quick switcher opened with results", ui.quickSwitcher.results > 0, JSON.stringify(ui.quickSwitcher));

  // Wait until the lazy QuickSwitcher dialog and matching virtualized rows mount in the DOM.
  const audit = await waitFor(
    "quick switcher DOM mounted with rows",
    () => api.call<LayoutAuditPayload>("layout_audit", { surface: "quick-switcher" }),
    (a) => a.mounted && a.counts.rows > 0,
    { timeoutMs: 5_000 },
  );
  check("quick switcher mounted", audit.mounted === true, JSON.stringify(audit));
  check(
    "no horizontal overflow",
    audit.counts.horizontalOverflow === 0,
    JSON.stringify(audit.horizontalOverflow),
  );
  check(
    "no overlapping sibling rows",
    audit.counts.overlappingSiblings === 0,
    JSON.stringify(audit.overlappingSiblings),
  );
  check(
    "long filename wrapped across lines",
    audit.counts.wrappedRows >= 1,
    `wrappedRows=${audit.counts.wrappedRows}, rows=${audit.counts.rows}`,
  );
  check("layout audit overall ok", audit.ok === true, JSON.stringify(audit.counts));

  const shot = await captureSurface(api.cdp, "quick-switcher", out, { scale: 2 });
  check("cropped screenshot captured", shot.bytes > 1_000, JSON.stringify(shot.clip));
  console.log(`wrote ${shot.path} (${shot.bytes} B, ${Math.round(shot.clip.width)}x${Math.round(shot.clip.height)})`);
} finally {
  await api.call("quick_switcher", { open: false }).catch(() => undefined);
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("quick-switcher.wrap", Date.now() - started);
