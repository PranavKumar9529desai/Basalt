/**
 * Capture the top-left corner: the ribbon band cell and the dock's icon row
 * must read as one continuous 40px row, with the vertical seam starting below.
 *
 *   bun run agent:run scripts/agent/scenarios/corner-shot.ts [--out /tmp/corner.png]
 */
import { writeFileSync } from "node:fs";
import { arg } from "../args";
import { check, report } from "../checks";
import { resolveArtifactPath } from "../instance";
import { session } from "../session";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Chrome {
  ribbon: (Box & { borderRightWidth: string; bodyBorderRightWidth: string }) | null;
  headers: Array<{ kind: string; box: Box | null }>;
}

const started = Date.now();
const api = await session();
const out = arg("out") || resolveArtifactPath("corner.png");
const chrome = await api.call<Chrome>("workspace_chrome");
const ribbon = chrome.ribbon;
const dockHeader = chrome.headers.find((header) => header.kind === "dock")?.box;

check("ribbon root has no full-height seam", ribbon?.borderRightWidth === "0px", ribbon?.borderRightWidth);
check("ribbon body paints the seam below the band", ribbon?.bodyBorderRightWidth === "0.8px", ribbon?.bodyBorderRightWidth);
check("dock header starts at the ribbon edge", Boolean(ribbon && dockHeader && dockHeader.x === ribbon.x + ribbon.width), JSON.stringify({ ribbon, dockHeader }));

if (!ribbon || !dockHeader) {
  process.exitCode = report("workspace.corner-shot", Date.now() - started);
} else {
  const clip = {
    x: ribbon.x,
    y: ribbon.y,
    width: Math.min(520, dockHeader.x + dockHeader.width - ribbon.x),
    height: ribbon.height > 0 ? 60 : 60,
    scale: 2,
  };
  const shot = await api.cdp.send<{ data: string }>("Page.captureScreenshot", {
    format: "png",
    clip,
    captureBeyondViewport: false,
  });
  writeFileSync(out, Buffer.from(shot.data, "base64"));
  console.log(`wrote ${out} (${clip.width}x${clip.height} @2x)`);
  process.exitCode = report("workspace.corner-shot", Date.now() - started);
}
