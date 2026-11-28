/**
 * Capture the command palette after a filter re-rank for final visual sign-off.
 * Motion is established by the frame probe; this is only the picture.
 *
 *   bun run agent:run scripts/agent/scenarios/palette-reflow-shot.ts \
 *     --out /tmp/palette-reflow-final.png
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureElement } from "../screenshot";
import { session } from "../session";

interface ProbeResult {
  steps: Array<{ rowCount: number | null; activeAnimations: number }>;
}

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");
await api.cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });

const out = arg("out") || resolveArtifactPath("palette-reflow-final.png");
mkdirSync(dirname(out), { recursive: true });

const probe = (action: string, ms = 1_200) =>
  api.call<ProbeResult>("frame_probe", { surface: "palette", action, ms });
await probe("close", 1_000);
await probe("open", 1_500);
const leftover = await api.cdp.evaluate<number>(
  `document.querySelector('input[aria-controls="command-palette-results"]')?.value.length ?? 0`,
);
if (leftover > 0) await probe(`backspace:${leftover}`, 1_500);
const typed = await probe("type:open");
check("palette shows filtered rows", (typed.steps.at(-1)?.rowCount ?? 0) > 0);

const shot = await captureElement(api.cdp, "[data-palette]", out, {
  margin: 12,
  scale: 2,
});
check("final screenshot captured", shot.bytes > 1_000, JSON.stringify(shot.clip));
console.log(`wrote ${shot.path} (${shot.bytes} B)`);

process.exitCode = report("palette.reflow-shot", Date.now() - started);
