/**
 * Theme screenshot matrix — full screenshots, real theme path, trial-first.
 *
 * Re-architected off the old hand-rolled CDP/screencast script
 * (`scripts/platform/theme-matrix.mjs`, since removed): no hand-spawned
 * Electron, no second protocol client, no screencast, no raw DOM note poking.
 * Runs on the canonical agent layer:
 *
 *   bun run agent:dev --id theme-matrix            # isolated instance
 *   bun run agent:doctor
 *   bun run theme:matrix                            # regenerate docs/theme-matrix
 *   bun run agent:run scripts/agent/scenarios/theme-matrix.ts \
 *       --only dark,catppuccin-latte --out /tmp/opencode/theme-trial   # trial
 *   bun run agent:run scripts/agent/scenarios/theme-matrix.ts --limit 2 --out /tmp/opencode/theme-trial
 *
 * Per theme: `frame_probe {surface:"app", action:"theme:<id>"}` writes the same
 * `setTheme` the picker writes (ThemeProvider applies attributes + contrast,
 * clears Mermaid/math, fires `MERMAID_APPEARANCE_EVENT`); then settle; then
 * `captureWindow` -> `Page.captureScreenshot` PNG full viewport @2x. Stale
 * frames are rejected. Output is verified; a failed theme fails the run.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { type ThemeId, type ThemeMode, themes } from "@workspace/theme/manifest";
import { arg, flag } from "../args";
import { check, report, waitFor } from "../checks";
import { captureWindow } from "../screenshot";
import { session, type Session } from "../session";

const started = Date.now();
const outDir = arg("out", "docs/theme-matrix")!;
const onlyArg = arg("only");
const limitArg = arg("limit");
const trial = flag("trial");
const scale = Number(arg("scale", "2")) || 2;
// Viewport resolution order (no tiny 1100x660 default — a small forced
// viewport made screenshots "only part of" a large display):
//   1. explicit --width + --height (or THEME_MATRIX_WIDTH/HEIGHT) -> force that
//   2. `--no-force-viewport` -> capture the app's actual rendered window size
//   3. otherwise auto-detect the real screen (`screen.availWidth/Height`) and
//      force the app to fill it for a full-screen, uncropped capture.
const widthArg = arg("width", process.env.THEME_MATRIX_WIDTH);
const heightArg = arg("height", process.env.THEME_MATRIX_HEIGHT);
const noForceViewport = flag("no-force-viewport");
const explicitViewport =
  widthArg && heightArg ? { width: Number(widthArg) || 0, height: Number(heightArg) || 0 } : null;
const NOTE = arg("note");
const MIN_BYTES = 1_000;

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Two animation frames: let CSS + theme reactions paint before capture. */
async function twoFrames(api: Session): Promise<void> {
  await api.cdp
    .evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))", {
      awaitPromise: true,
      returnByValue: true,
    })
    .catch(() => undefined);
}

/** Fonts settled; theme applied; one paint after. */
async function settle(api: Session, id: ThemeId, mode: ThemeMode): Promise<void> {
  await waitFor(
    `theme ${id} applied`,
    () => api.cdp.evaluate<string | null>("document.documentElement.getAttribute('data-theme')", { returnByValue: true }),
    (v) => v === id,
    { timeoutMs: 4_000 },
  );
  await waitFor(
    `mode ${mode} applied`,
    () =>
      api.cdp.evaluate<string | null>("document.documentElement.getAttribute('data-theme-mode')", {
        returnByValue: true,
      }),
    (v) => v === mode,
    { timeoutMs: 4_000 },
  );
  await api.cdp
    .evaluate("document.fonts.ready.then(() => true)", { awaitPromise: true, returnByValue: true })
    .catch(() => undefined);
  await twoFrames(api);
  await delay(80);
}

function selected(): Array<{ id: ThemeId; mode: ThemeMode }> {
  let list = themes.map((t) => ({ id: t.id, mode: t.mode }));
  if (onlyArg) {
    const wanted = new Set(onlyArg.split(",").map((s) => s.trim()).filter(Boolean));
    const known = new Set(list.map((t) => t.id));
    for (const id of wanted) check(`theme id known: ${id}`, known.has(id as ThemeId), id);
    list = list.filter((t) => wanted.has(t.id));
  }
  const cap = trial ? 2 : limitArg ? Math.max(0, Math.trunc(Number(limitArg)) || 0) : Infinity;
  return list.slice(0, cap);
}

const api = await session();
const hashes: Record<string, string> = {};
let appliedOverride = false;
try {
  check("agent registry ready", api.info.mutate === true, `mutate=${api.info.mutate}`);
  mkdirSync(outDir, { recursive: true });
  await api.cdp.send("Page.bringToFront").catch(() => undefined);
  // A backgrounded window throttles requestAnimationFrame, which stalls both
  // the theme probe and the paint-settle wait.
  await api.cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => undefined);
  // Force a full-screen, uncropped capture size (explicit, or auto-detected
  // screen size); `--no-force-viewport` captures the actual rendered window.
  let forced: { width: number; height: number } | null = explicitViewport;
  if (!forced && !noForceViewport) {
    const screen = await api.cdp
      .evaluate<string>(
        "JSON.stringify({ w: (screen.availWidth || screen.width || 0), h: (screen.availHeight || screen.height || 0) })",
        { returnByValue: true },
      )
      .then((json) => JSON.parse(json) as { w: number; h: number })
      .catch(() => null);
    if (screen && screen.w > 0 && screen.h > 0) forced = { width: screen.w, height: screen.h };
  }
  if (forced) {
    appliedOverride = await api.cdp
      .send("Emulation.setDeviceMetricsOverride", {
        width: forced.width,
        height: forced.height,
        deviceScaleFactor: 1,
        mobile: false,
      })
      .then(() => true)
      .catch(() => false);
  }

  // Optional note, opened by vault-relative PATH through the agent tool, not DOM
  // pokes. If no `--note` is given we screenshot the app as-is (populated file
  // tree from the real vault); we never invent a note name.
  if (NOTE) {
    const opened = await api.call<{ tabId?: string }>("note_open", { path: NOTE, mode: "current" });
    check("note opened by path", typeof opened.tabId === "string", JSON.stringify(opened));
    await waitFor(
      "editor mounted",
      () => api.call<{ hasEditor: boolean }>("editor_state"),
      (s) => s.hasEditor === true,
      { timeoutMs: 15_000 },
    );
    // `hasEditor` is true before note text loads; wait for actual content so we
    // never screenshot a title-only pane. `editor_state.chars` is measurable.
    await waitFor(
      "editor content loaded",
      () => api.call<{ hasEditor: boolean; chars?: number }>("editor_state"),
      (s) => s.hasEditor === true && (s.chars ?? 0) > 0,
      { timeoutMs: 15_000 },
    );
  }

  const list = selected();
  check("themes selected", list.length > 0, `${list.length}`);
  let lastHash: string | null = null;
  let lastClip = { width: 0, height: 0 };

  for (const theme of list) {
    // Canonical theme switch (same setting the picker writes).
    await api.call("frame_probe", { surface: "app", action: `theme:${theme.id}`, ms: 600 });
    await settle(api, theme.id, theme.mode);

    const outPath = path.join(outDir, `${theme.id}.png`);
    const shot = await captureWindow(api.cdp, outPath, scale);
    const bytes = readFileSync(outPath);
    const hash = sha256(bytes);
    check(`screenshot ${theme.id}`, shot.bytes >= MIN_BYTES, `${shot.bytes} bytes`);
    check(`full viewport ${theme.id}`, shot.clip.width > 0 && shot.clip.height > 0, JSON.stringify(shot.clip));
    lastClip = { width: shot.clip.width, height: shot.clip.height };
    check(`not stale ${theme.id}`, hash !== lastHash, theme.id);
    hashes[theme.id] = hash;
    lastHash = hash;
  }

  const manifest = {
    note: "Full PNG screenshots produced by scripts/agent/scenarios/theme-matrix.ts on the agent layer. Review changes before committing. Regenerate with `bun run theme:matrix`.",
    viewport: lastClip,
    scale,
    format: "png",
    themeModeSource: "@workspace/theme/manifest themeMode()",
    themes: hashes,
  };
  writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 1)}\n`);
  check("manifest written", Object.keys(hashes).length === list.length, `${Object.keys(hashes).length}/${list.length}`);
} finally {
  // Only clear what we set; never clear a pre-existing app override.
  if (appliedOverride) await api.cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
  await api.cdp.send("Emulation.setFocusEmulationEnabled", { enabled: false }).catch(() => undefined);
  api.close();
}

process.exitCode = report("theme.matrix", Date.now() - started);
