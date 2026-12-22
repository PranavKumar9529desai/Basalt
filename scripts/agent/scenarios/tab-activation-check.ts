/**
 * Tab-activation budget check over the durable `frame_probe` `tabs` surface.
 *
 *   bun run agent:run scripts/agent/scenarios/tab-activation-check.ts
 *
 * Seeds two deterministic fixture notes, opens them as tabs, runs the 20 warmed
 * switches at 200ms, and asserts the issue #582 activation budgets: zero
 * layout reads during activation, zero foreign mutations, zero activation-frame
 * React commits, and no frame gap above 20ms in the dev/bench instance.
 */
import { check, report, waitFor } from "../checks";
import { session } from "../session";

interface FrameProbeResult {
  frames: number;
  p50: number;
  p95: number;
  max: number;
  long20: number;
  long33: number;
  rafSamples: number;
  LayoutCount: number;
  LayoutDurationMs: number;
  RecalcStyleCount: number;
  RecalcStyleDurationMs: number;
  ScriptDurationMs: number;
  tabs: {
    switches: number;
    layoutReads: number;
    layoutReadStacks: string[];
    mutatedNodes: number;
    foreignMutations: number;
    foreignTargets: string[];
    maxActivationCommits: number | null;
    samples: Array<{ index: number; ms: number; gapMs: number | null; layoutReads: number }>;
  } | null;
}

const started = Date.now();
const api = await session();
const focusedAtStart = await api.cdp
  .evaluate<boolean>("document.hasFocus()", { timeoutMs: 5_000 })
  .catch(() => false);
await api.cdp
  .send("Emulation.setFocusEmulationEnabled", { enabled: true })
  .catch(() => undefined);
let seededA: string | null = null;
let seededB: string | null = null;

try {
  const a = await api.call<{ path: string }>("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "tab activation a",
    content: "# Tab activation A\n\nFirst note for the activation probe.\n",
    open: true,
  });
  seededA = a.path;
  const b = await api.call<{ path: string }>("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "tab activation b",
    content: "# Tab activation B\n\nSecond note for the activation probe.\n",
    open: false,
  });
  seededB = b.path;

  await api.call("note_open", { path: seededB, mode: "tab" });
  await waitFor(
    "second fixture tab active",
    () => api.call<{ activeNote: { path: string } | null }>("app_state"),
    (state) => state.activeNote?.path === seededB,
    { timeoutMs: 8_000 },
  );

  const result = await api.call<FrameProbeResult>("frame_probe", {
    surface: "tabs",
    action: "activate",
  });
  const tabs = result.tabs;
  check("activation probe ran", tabs !== null, "tabs evidence missing");
  check("20 warmed switches ran", tabs?.switches === 20, String(tabs?.switches));
  check(
    "frames were sampled",
    result.rafSamples >= 2 && result.frames > 0,
    `rafSamples=${result.rafSamples} frames=${result.frames}`,
  );
  if (focusedAtStart) {
    check(
      "no frame gap above 20ms",
      result.long20 === 0,
      `long20=${result.long20} p95=${result.p95} max=${result.max}`,
    );
  } else {
    console.error(
      `note: frame-gap budget skipped because the window was not focused at start ` +
        `(long20=${result.long20} p95=${result.p95} max=${result.max}); ` +
        `focus the app and rerun before quoting frame timings`,
    );
  }
  check(
    "zero activation layout reads",
    tabs?.layoutReads === 0,
    `reads=${tabs?.layoutReads} ${tabs?.layoutReadStacks.slice(0, 2).join(" | ") ?? ""}`,
  );
  check(
    "zero activation-frame React commits",
    tabs?.maxActivationCommits === 0,
    String(tabs?.maxActivationCommits),
  );
  check(
    "zero foreign DOM mutations",
    tabs?.foreignMutations === 0,
    `foreign=${tabs?.foreignMutations} ${tabs?.foreignTargets.slice(0, 3).join(" | ") ?? ""}`,
  );
} finally {
  await api.cdp
    .send("Emulation.setFocusEmulationEnabled", { enabled: false })
    .catch(() => undefined);
  if (seededA || seededB) {
    for (const path of [seededA, seededB]) {
      if (!path) continue;
      const leaves = await api.call<{ items: Array<{ id: string; path: string }> }>(
        "list_tabs",
        { limit: 200 },
      );
      for (const tab of leaves.items) {
        if (tab.path === path) {
          await api.call("tab_close", { tabId: tab.id }).catch(() => undefined);
        }
      }
    }
  }
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("tab-activation", Date.now() - started);
