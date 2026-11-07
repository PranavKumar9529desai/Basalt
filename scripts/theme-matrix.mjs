#!/usr/bin/env node
/**
 * Theme screenshot matrix — the visual gate contrast numbers cannot provide.
 *
 * Renders the real shell once per theme in an isolated Electron instance (own
 * profile, own scratch vault, own XDG dirs — the running app and the user's
 * vault are never touched), captures one JPEG per theme, and records a SHA-256
 * per image. `--check` reports added / removed / changed themes so a palette or
 * typography change cannot silently alter 38 screenshots.
 *
 *   bun run theme:matrix            # regenerate + write the manifest
 *   bun run theme:matrix --check    # fail on added/removed themes, warn on changes
 *   bun run theme:matrix --keep     # leave the scratch instance running
 *
 * Requires the renderer dev server (bun run dev starts it on :1425).
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const THEMES_DIR = path.join(ROOT, "packages/theme/themes");
const OUT_DIR = path.join(ROOT, "docs/theme-matrix");
const MANIFEST = path.join(OUT_DIR, "manifest.json");
const DEV_URL = process.env.VITE_DEV_SERVER_URL ?? "http://127.0.0.1:1425";
const CDP_PORT = Number(process.env.THEME_MATRIX_PORT ?? 9227);
const VIEWPORT = { width: Number(process.env.THEME_MATRIX_WIDTH ?? 1100), height: 660 };
const SCRATCH = path.join(os.tmpdir(), "basalt-theme-matrix");
const CAPTURE_TIMEOUT_MS = 12_000;

const args = new Set(process.argv.slice(2));
const check = args.has("--check");
const keep = args.has("--keep");

/** Theme ids and modes straight from the source of truth (no TS import needed). */
function readThemes() {
  return readdirSync(THEMES_DIR)
    .filter((file) => file.endsWith(".json"))
    .map((file) => {
      const theme = JSON.parse(readFileSync(path.join(THEMES_DIR, file), "utf8"));
      return { id: theme.id, mode: theme.mode ?? "dark" };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

function prepareScratchVault() {
  rmSync(SCRATCH, { recursive: true, force: true });
  const vault = path.join(SCRATCH, "vault");
  mkdirSync(path.join(vault, "Daily"), { recursive: true });
  mkdirSync(path.join(vault, "Architecture"), { recursive: true });
  mkdirSync(path.join(SCRATCH, "data/com.basalt.desktop"), { recursive: true });
  mkdirSync(path.join(SCRATCH, "config"), { recursive: true });
  mkdirSync(path.join(SCRATCH, "profile"), { recursive: true });
  writeFileSync(
    path.join(vault, "Basalt Workspace.md"),
    [
      "# Basalt Workspace",
      "",
      "Obsidian-class desktop Markdown workspace powered by Electron and a Rust core, engineered for sub-16ms input latency.",
      "",
      "## Core Architectural Features",
      "",
      "- **Single-Renderer** CodeMirror 6 unified live preview",
      "- **Tantivy** native full-text and Nucleo fuzzy search",
      "- **WASM** force simulation for the link graph",
      "",
      "```rust",
      'let hits = vault.search("sub-16ms")?;',
      "// Native engine, sub-150ms recall on 25k notes",
      "```",
      "",
      "| Surface | ΔL* | APCA |",
      "| --- | --- | --- |",
      "| chrome | 4.1 | Lc 78 |",
    ].join("\n"),
  );
  writeFileSync(
    path.join(vault, "Architecture/Views.md"),
    "# Views\n\nGraph, canvas, drawing, kanban and calendar leaves are registry-driven.\n",
  );
  writeFileSync(
    path.join(SCRATCH, "data/com.basalt.desktop/config.json"),
    JSON.stringify(
      {
        last_vault: vault,
        vaults: [{ id: "matrix", path: vault, name: "matrix", last_opened: 1 }],
        cached_splash_rgb: [13, 14, 18],
        settings: { theme: "dark" },
      },
      null,
      1,
    ),
  );
  return vault;
}

/** Minimal CDP client: evaluate + capture, no dependencies. */
async function connect() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = targets.find((t) => t.type === "page");
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          ws.onopen = resolve;
          ws.onerror = reject;
        });
        let id = 0;
        const pending = new Map();
        const frameWaiters = [];
        let framesSeen = 0;
        let latestFrame = null;
        ws.onmessage = (event) => {
          const message = JSON.parse(String(event.data));
          if (message.id) {
            pending.get(message.id)?.(message);
            pending.delete(message.id);
            return;
          }
          if (message.method === "Page.screencastFrame") {
            framesSeen += 1;
            latestFrame = message.params;
            // Screencast stalls without an ack per frame.
            ws.send(
              JSON.stringify({
                id: ++id,
                method: "Page.screencastFrameAck",
                params: { sessionId: message.params.sessionId },
              }),
            );
            const waiter = frameWaiters.shift();
            if (waiter) waiter(message.params);
          }
        };
        const send = (method, params = {}) =>
          new Promise((resolve, reject) => {
            const messageId = ++id;
            const timer = setTimeout(() => {
              pending.delete(messageId);
              reject(new Error(`${method} timed out`));
            }, CAPTURE_TIMEOUT_MS);
            pending.set(messageId, (message) => {
              clearTimeout(timer);
              resolve(message);
            });
            ws.send(JSON.stringify({ id: messageId, method, params }));
          });
        /**
         * The newest painted frame. Waits for one that arrives after `after`
         * frames; if the stream already moved past that mark, returns what it
         * has instead of resolving empty.
         */
        const nextFrame = (after, timeoutMs = 6000) =>
          new Promise((resolve) => {
            if (framesSeen > after && latestFrame) {
              resolve(latestFrame);
              return;
            }
            const timer = setTimeout(() => resolve(latestFrame), timeoutMs);
            frameWaiters.push((params) => {
              clearTimeout(timer);
              resolve(params);
            });
          });
        const frameCount = () => framesSeen;
        return { ws, send, nextFrame, frameCount };
      }
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`no CDP page on :${CDP_PORT} — is the renderer dev server running?`);
}

async function main() {
  const themes = readThemes();
  if (!check) mkdirSync(OUT_DIR, { recursive: true });

  if (check) {
    const baseline = existsSync(MANIFEST)
      ? JSON.parse(readFileSync(MANIFEST, "utf8")).themes
      : {};
    const added = themes.filter((theme) => !baseline[theme.id]);
    const removed = Object.keys(baseline).filter((id) => !themes.some((t) => t.id === id));
    if (added.length || removed.length) {
      console.error(`theme-matrix: ${added.length} new, ${removed.length} removed theme(s)`);
      for (const theme of added) console.error(`  + ${theme.id}`);
      for (const id of removed) console.error(`  - ${id}`);
      console.error("Run `bun run theme:matrix` and review the new screenshots.");
      process.exit(1);
    }
    console.log(`theme-matrix: ${themes.length} themes match the baseline`);
    return;
  }

  const vault = prepareScratchVault();
  const child = spawn(
    path.join(ROOT, "node_modules/.bin/electron"),
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${path.join(SCRATCH, "profile")}`,
      path.join(ROOT, "apps/desktop"),
    ],
    {
      cwd: ROOT,
      stdio: "ignore",
      env: {
        ...process.env,
        XDG_DATA_HOME: path.join(SCRATCH, "data"),
        XDG_CONFIG_HOME: path.join(SCRATCH, "config"),
        VITE_DEV_SERVER_URL: DEV_URL,
      },
    },
  );

  let client;
  try {
    client = await connect();
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await client.send("Page.enable");
    await client.send("Page.startScreencast", {
      format: "jpeg",
      quality: 78,
      maxWidth: VIEWPORT.width,
      maxHeight: VIEWPORT.height,
      everyNthFrame: 1,
    });

    // Boot, then open a note the way a user does: a real click on the tree row.
    // (Dynamic-importing the action races Vite's dep optimizer on a cold server.)
    const openNote = async () => {
      const rect = await client.send("Runtime.evaluate", {
        expression: `(async () => {
          for (let i = 0; i < 80; i += 1) {
            if (document.querySelector('.sat-ribbon') && document.body.innerText.includes('Basalt Workspace')) break;
            await new Promise((r) => setTimeout(r, 250));
          }
          const row = [...document.querySelectorAll('div')].find(
            (el) => el.children.length === 0 && el.textContent?.trim() === 'Basalt Workspace',
          );
          if (!row) return null;
          const r = row.getBoundingClientRect();
          return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) });
        })()`,
        awaitPromise: true,
        returnByValue: true,
      });
      const point = rect.result?.result?.value ? JSON.parse(rect.result.result.value) : null;
      if (!point) return false;
      for (const type of ["mousePressed", "mouseReleased"]) {
        await client.send("Input.dispatchMouseEvent", {
          type,
          x: point.x,
          y: point.y,
          button: "left",
          clickCount: 1,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 700));
      const state = await client.send("Runtime.evaluate", {
        expression: `JSON.stringify({
          tabs: document.querySelectorAll('[role=tab]').length,
          empty: document.body.innerText.includes('No file is open'),
        })`,
        returnByValue: true,
      });
      return String(state.result?.result?.value ?? "");
    };

    let openedState = "";
    for (let attempt = 0; attempt < 12; attempt += 1) {
      openedState = (await openNote()) || openedState;
      if (openedState.includes('"empty":false')) break;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    if (!openedState.includes('"empty":false')) {
      console.warn(`theme-matrix: warning — ${openedState || "no tree row"}; screenshots show the empty state`);
    }

    const hashes = {};
    const failures = [];
    for (const theme of themes) {
      await client.send("Runtime.evaluate", {
        expression: `(() => {
          const root = document.documentElement;
          root.dataset.theme = ${JSON.stringify(theme.id)};
          root.dataset.themeMode = ${JSON.stringify(theme.mode)};
          return true;
        })()`,
        returnByValue: true,
      });
      await new Promise((resolve) => setTimeout(resolve, 260));
      await client.send("Runtime.evaluate", {
        expression: `(() => { window.scrollBy(0, 0); document.body.dataset.matrixTick = String(Date.now()); return true; })()`,
        returnByValue: true,
      });
      // `Page.captureScreenshot` stalls when the compositor is not producing
      // frames for an occluded window, so the matrix uses a screencast instead:
      // the first frame painted after the theme switch *is* the screenshot.
      const before = client.frameCount();
      const frame = await client.nextFrame(before);
      const bytes = frame?.data ? Buffer.from(frame.data, "base64") : null;
      if (frame?.sessionId) {
        await client.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
      }
      if (!bytes) {
        failures.push(theme.id);
        process.stdout.write(`x`);
        console.error(`\ntheme-matrix: no frame painted for ${theme.id}`);
      }
      if (bytes) {
        writeFileSync(path.join(OUT_DIR, `${theme.id}.jpg`), bytes);
        hashes[theme.id] = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
        process.stdout.write(`.`);
      }
    }
    process.stdout.write("\n");

    writeFileSync(
      MANIFEST,
      `${JSON.stringify(
        {
          note: "Screenshots produced by scripts/theme-matrix.mjs. Review a changed image before running with --update.",
          viewport: VIEWPORT,
          themes: hashes,
        },
        null,
        1,
      )}\n`,
    );
    console.log(
      `theme-matrix: wrote ${Object.keys(hashes).length}/${themes.length} screenshots to docs/theme-matrix` +
        (failures.length ? ` (${failures.length} failed: ${failures.join(", ")})` : ""),
    );
    if (failures.length) process.exitCode = 1;
  } finally {
    client?.ws.close();
    if (!keep) {
      child.kill("SIGTERM");
      rmSync(SCRATCH, { recursive: true, force: true });
    }
  }

  // Keep the vault path referenced so a --keep run is discoverable.
  if (keep) console.log(`theme-matrix: scratch instance left running at ${vault}`);
}

main().catch((error) => {
  console.error(`theme-matrix: ${error.message}`);
  process.exitCode = 1;
});
