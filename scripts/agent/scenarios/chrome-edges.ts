/**
 * Workspace edge chrome: the right-dock toggle stays in the top-right pane
 * header in both dock states, and the caption inset follows the window edge.
 * Clicks the real toggle (coordinates from the tool) and restores the state.
 */
import { check, report, waitFor } from "../checks";
import { session, type Session } from "../session";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Chrome {
  workspace: Box;
  docks: Array<{ side: string | null; width: number; box: Box }>;
  headers: Array<{ kind: string; slots: string[] }>;
  toggles: Array<{ side: string | null; host: string; label: string; box: Box | null }>;
  toggleCount: number;
}

async function read(api: Session): Promise<Chrome> {
  return api.call<Chrome>("workspace_chrome");
}

function rightDockWidth(state: Chrome): number {
  return state.docks.find((dock) => dock.side === "right")?.width ?? 0;
}

async function clickBox(api: Session, box: Box): Promise<void> {
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  const base = { x, y, button: "left", clickCount: 1 };
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base });
}

async function toggleRight(api: Session): Promise<Chrome> {
  const startLabel = (await read(api)).toggles[0]?.label;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const state = await read(api);
    if (state.toggles[0]?.label !== startLabel) return state;
    const box = state.toggles[0]?.box;
    if (!box) throw new Error(`toggleRight: no toggle box (attempt ${attempt})`);
    await clickBox(api, box);
    try {
      return await waitFor(
        "right dock toggles",
        () => read(api),
        (next) => next.toggles[0]?.label !== startLabel,
        { timeoutMs: 400 },
      );
    } catch {
      // The click landed while the header was still settling; re-read and retry.
    }
  }
  throw new Error("toggleRight: the click never reached the toggle");
}

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");
const before = await read(api);
const toggle = before.toggles.find((entry) => entry.side === "dock-right");
check("right toggle exists", Boolean(toggle), JSON.stringify(before.toggles));
const mac = process.platform === "darwin";
const expectedInitialHost = mac && !toggle?.label.startsWith("Expand") ? "dock" : "pane";
check("right toggle lives in its platform edge header", toggle?.host === expectedInitialHost, toggle?.host);
check("pane headers mount exactly one window control", before.toggleCount === 1, String(before.toggleCount));
check("the dock headers never mount a toggle", before.headers.filter((h) => h.kind === "dock").every((h) => !h.slots.includes("dock-right")));

if (!toggle?.box) {
  process.exitCode = report("workspace.chrome-edges", Date.now() - started);
} else {
  const startedCollapsed = toggle.label.startsWith("Expand");
  await toggleRight(api);
  await waitFor(
    "right dock settles",
    () => read(api),
    (state) => {
      const width = rightDockWidth(state);
      return startedCollapsed ? width > 200 : width < 2;
    },
    { timeoutMs: 2_000 },
  );

  const after = await read(api);
  const viewportWidth = await api.cdp.evaluate<number>("innerWidth");
  check(
    "the workspace stays inside the viewport when the dock is open",
    after.workspace.width <= viewportWidth,
    `${after.workspace.width} > ${viewportWidth}`,
  );
  const insetCount = await api.cdp.evaluate<number>(
    `document.querySelectorAll("[data-caption-inset]").length`,
  );
  if (process.platform !== "darwin") {
    check("exactly one caption inset in the band", insetCount === 1, String(insetCount));
  }
  const pane = after.headers.find((header) => header.kind === "pane");
  check("still exactly one window control", after.toggleCount === 1, String(after.toggleCount));
  const expectedHost = mac && startedCollapsed ? "dock" : "pane";
  check(
    "the toggle stays in its platform edge header",
    after.toggles[0]?.host === expectedHost,
    after.toggles[0]?.host,
  );
  check("the dock header never mounts a toggle", after.headers.filter((h) => h.kind === "dock").every((h) => !h.slots.includes("dock-right")));

  if (startedCollapsed) {
    check("expanded: the dock owns the caption inset", rightDockWidth(after) > 200 && pane?.slots.includes("caption-inset") !== true, JSON.stringify(pane?.slots));
  } else {
    check("collapsed: the pane owns the caption inset", pane?.slots.includes("caption-inset") === true, JSON.stringify(pane?.slots));
  }

  await toggleRight(api);
  await waitFor(
    "right dock restored",
    () => read(api),
    (state) => (startedCollapsed ? rightDockWidth(state) < 2 : rightDockWidth(state) > 200),
  );
  process.exitCode = report("workspace.chrome-edges", Date.now() - started);
}
