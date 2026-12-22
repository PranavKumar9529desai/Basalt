/**
 * Verify tab strip motion on the running app: a close displaces survivors and
 * plays motion, and reduced motion makes the change instant. Intermediate
 * positions are verified visually with the Witness scenario, not here — CDP
 * frame sampling drops samples under load.
 *
 *   bun run agent:run scripts/agent/scenarios/tab-strip-reflow.ts
 */
import { check, report } from "../checks";
import { session } from "../session";

interface ProbeResult {
  ok: boolean;
  reducedMotion: boolean;
  tabCount: number;
  frameCount: number;
  overlaysSeen: boolean;
  maxAnimatingPills: number;
  survivors: Array<{ id: string; fromX: number; toX: number }>;
}

const started = Date.now();
const api = await session();
await api.cdp
  .send("Emulation.setFocusEmulationEnabled", { enabled: true })
  .catch(() => undefined);

const note = "best note added here.md";
for (let i = 0; i < 15; i += 1) {
  await api.call("note_open", { path: note, mode: "tab" });
}

const reorder = await api.call<ProbeResult>("tab_reflow_probe", {
  action: "reorder",
  ms: 240,
});
check("reorder probe succeeded", reorder.ok, JSON.stringify(reorder.survivors));
check("reorder animated the dropped pills", reorder.maxAnimatingPills > 0, String(reorder.maxAnimatingPills));
check("reorder displaced survivors", reorder.survivors.length > 0, String(reorder.survivors.length));

const visible = await api.call<{
  items: Array<{ id: string; active: boolean }>;
}>("list_tabs", { limit: 40 });
const active = visible.items.find((row) => row.active) ?? visible.items[0];
check("a tab is available to close", Boolean(active), JSON.stringify(visible.items.slice(0, 3)));

const close = await api.call<ProbeResult>("tab_reflow_probe", {
  action: "close",
  tabId: active?.id,
  ms: 300,
});
check("close probe succeeded", close.ok, JSON.stringify(close.survivors));
check("closing overlay was present", close.overlaysSeen, String(close.overlaysSeen));
check("survivors animated", close.maxAnimatingPills > 0, String(close.maxAnimatingPills));
check("survivors were displaced", close.survivors.length > 0, String(close.survivors.length));

await api.cdp.send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-reduced-motion", value: "reduce" }],
});
try {
  await new Promise((resolve) => setTimeout(resolve, 400));
  const next = await api.call<{ items: Array<{ id: string; active: boolean }> }>(
    "list_tabs",
    { limit: 40 },
  );
  const reduced = await api.call<ProbeResult>("tab_reflow_probe", {
    action: "close",
    tabId: next.items.find((row) => row.active)?.id ?? next.items[0]?.id,
    ms: 200,
  });
  check("reduced motion was active", reduced.reducedMotion, String(reduced.reducedMotion));
  check("reduced motion showed no closing overlay", !reduced.overlaysSeen, String(reduced.overlaysSeen));
} finally {
  await api.cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  await api.cdp
    .send("Emulation.setFocusEmulationEnabled", { enabled: false })
    .catch(() => undefined);
}

process.exitCode = report("tab-strip-reflow", Date.now() - started);
