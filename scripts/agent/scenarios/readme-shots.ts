/**
 * Capture the README's product screenshots from a live dev instance.
 *
 *   bun run agent:dev --id readme-shots
 *   bun run agent:run scripts/agent/scenarios/readme-shots.ts \
 *     --note "Basalt Showcase.md" --out docs/screenshots
 */
import { mkdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { arg } from "../args";
import { check, report } from "../checks";
import { captureElement, captureWindow } from "../screenshot";
import { session } from "../session";

interface GraphState {
  open: boolean;
  nodeCount?: number;
  alpha?: number | null;
  settled?: boolean;
}

const started = Date.now();
const out = arg("out", "docs/screenshots")!;
const note = arg("note", "Basalt Showcase.md")!;
mkdirSync(out, { recursive: true });

const api = await session();
await api.cdp.send("Page.bringToFront");

const opened = await api.call<{ tabId?: string }>("note_open", {
  path: note,
  mode: "current",
});
check("showcase note opened", typeof opened.tabId === "string", JSON.stringify(opened));
await delay(1200);

const editor = await api.call<{ hasEditor: boolean }>("editor_state");
check("editor mounted", editor.hasEditor === true, JSON.stringify(editor));

const workspace = await captureWindow(api.cdp, `${out}/workspace.png`, 1);
check("workspace captured", workspace.bytes > 10_000, JSON.stringify(workspace));

const graphTab = await api.call<{ tabId?: string; viewType?: string }>("graph_open");
check(
  "graph opened",
  typeof graphTab.tabId === "string" && graphTab.viewType === "graph",
  JSON.stringify(graphTab),
);

let graph: GraphState = { open: false };
const deadline = Date.now() + 45_000;
for (;;) {
  graph = await api.call<GraphState>("graph_state");
  if (
    graph.open &&
    (graph.nodeCount ?? 0) > 0 &&
    (graph.settled === true || (graph.alpha ?? 1) <= 0.01)
  ) {
    break;
  }
  if (Date.now() > deadline) break;
  await delay(300);
}
check("graph laid out", graph.open === true && (graph.nodeCount ?? 0) > 0, JSON.stringify(graph));

await api.call("graph_refit");
await delay(1200);

const graphShot = await captureWindow(api.cdp, `${out}/graph.png`, 1);
check("graph captured", graphShot.bytes > 10_000, JSON.stringify(graphShot));

const canvas = await captureElement(api.cdp, "canvas", `${out}/graph-canvas.png`, {
  margin: 0,
  scale: 1,
});
check("graph canvas captured", canvas.bytes > 10_000, JSON.stringify(canvas));

process.exitCode = report("readme.shots", Date.now() - started);
