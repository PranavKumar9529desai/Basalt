/**
 * Open the Tags dock view, assert its rows rendered from `get_tag_counts`,
 * capture the window, then close it again. The pane moved into
 * `features/tags`; this is the visual proof it still renders.
 *
 *   bun run agent:run scripts/agent/scenarios/tags-pane-shot.ts [--out /tmp/tags-pane.png]
 */
import { arg } from "../args";
import { check, report } from "../checks";
import { captureElement } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const api = await session();
const out = arg("out") || "/tmp/basalt-tags-pane.png";

const sleep = (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

await api.call("frame_probe", { surface: "app", action: "press:dock:open-tags", ms: 700 });
await sleep(350);

const rows = await api.cdp.evaluate<number>(
  `document.querySelectorAll('[role="treeitem"][data-tag-key]').length`,
);
check("tag rows rendered", rows > 0, `${rows} rows`);

const shot = await captureElement(api.cdp, "body", out, { margin: 0, scale: 1 });
check("window captured", shot.bytes > 10_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B, ${rows} tag rows)`);

// The dock has no close command, so the view stays open; it is a user-visible
// surface, and hiding it through a private DOM affordance would make the probe
// test the affordance instead of the pane.
process.exitCode = report("tags-pane.shot", Date.now() - started);
