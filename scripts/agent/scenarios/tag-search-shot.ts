/**
 * Capture the search modal for a query and assert it rendered rows instead of
 * the error state. The tag grammar has no other visual probe: `search_content`
 * proves the IPC payload, this proves the surface the user sees.
 *
 *   bun run agent:run scripts/agent/scenarios/tag-search-shot.ts \
 *     [--query "tag:mainframe/jcl"] [--out /tmp/basalt-tag-search.png]
 */
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

const started = Date.now();
const api = await session();

const query = arg("query") || "tag:mainframe";
const out = arg("out") || resolveArtifactPath("tag-search.png");

interface ProbeData {
  steps: Array<{ rowCount: number; valueLength: number }>;
}

const probe = (action: string) => api.call<ProbeData>("frame_probe", { surface: "search", action });
const sleep = (ms: number) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
};

// Close first: an already-open modal keeps its query, and typing into it would
// append to whatever the previous session left behind.
await probe("escape");
await sleep(150);
await probe("open");
await probe(`type:${query}`);
await sleep(400);
const settled = await probe("arrow:down");
const last = settled.steps.at(-1);
check("query occupies the input", (last?.valueLength ?? 0) > 0, JSON.stringify(last));
check("result rows rendered", (last?.rowCount ?? 0) > 0, JSON.stringify(last));

const dialogText = await api.cdp.evaluate<string>(`JSON.stringify(
  (document.querySelector('[role="dialog"]')?.textContent ?? "").slice(0, 2_000),
)`);
const text = JSON.parse(dialogText) as string;
check("error state absent", !text.includes("Search failed"), text.slice(0, 200));

// The query lives in the input's value, not in textContent.
const value = await api.cdp.evaluate<string>(
  `document.querySelector('[role="dialog"] input')?.value ?? ""`,
);
check("query in the input", value === query, value);

const shot = await captureElement(api.cdp, '[role="dialog"]', out, { margin: 12, scale: 2 });
check("modal captured", shot.bytes > 1_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B, ${last?.rowCount ?? 0} rows)`);

for (const type of ["keyDown", "keyUp"]) {
  await api.cdp.send("Input.dispatchKeyEvent", {
    type,
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
  });
}
const after = await api.cdp.evaluate<string | null>(
  `(() => (document.querySelector('[role="dialog"]') ? "open" : "closed"))()`,
);
check("modal closed after capture", after === "closed", String(after));

process.exitCode = report("tag-search.shot", Date.now() - started);
