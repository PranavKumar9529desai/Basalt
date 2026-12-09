import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findActiveRuntime } from "../lib/runtime-marker.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");

// 0. Preflight: ensure no active Electron instance already owns this userData directory
const activeInstance = findActiveRuntime(process.env.BASALT_USER_DATA_DIR);
if (activeInstance) {
  console.error(
    `[dev:electron] Cannot start dev instance: an active instance (PID ${activeInstance.marker.pid}, mode ${activeInstance.marker.mode}) is already running with userData at ${activeInstance.userDataDir}.`,
  );
  process.exit(1);
}

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 1425;
// Another Basalt dev session may hold 9222; keep the port overridable.
const CDP_PORT = process.env.BASALT_CDP_PORT ? parseInt(process.env.BASALT_CDP_PORT, 10) : 9222;
const HOST = "127.0.0.1";

function isPortOpen(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host }, () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

// 1. Build Electron main & preload bundles
console.log("[dev:electron] Bundling Electron main and preload scripts...");
const buildProc = spawn("bun", ["run", "--cwd", "apps/desktop", "build:host"], {
  cwd: root,
  stdio: "inherit",
});

await new Promise((resolve, reject) => {
  buildProc.on("exit", (code) => {
    if (code === 0) resolve();
    else reject(new Error(`Electron build failed with code ${code}`));
  });
});

// 2. Build the native addon every time (cargo is incremental).
// A stale addon silently runs the previous Rust engine while the renderer
// shows the current TS — the exact failure mode that makes live DQL differ
// from `cargo test`. Set BASALT_SKIP_ADDON_BUILD=1 only when intentional.
if (process.env.BASALT_SKIP_ADDON_BUILD !== "1") {
  console.log("[dev:electron] Building native addon (basalt-napi)...");
  const cargoProc = spawn("bun", ["run", "build:addon:debug"], {
    cwd: root,
    stdio: "inherit",
  });
  const code = await new Promise((resolve) => cargoProc.on("exit", resolve));
  if (code !== 0) throw new Error(`native addon build failed with code ${code}`);
}

// 3. Start Vite dev server if not already running
let viteChild = null;
const isOpen = await isPortOpen(PORT, HOST);
if (isOpen) {
  if (process.env.BASALT_STRICT_NEW_VITE === "1") {
    console.error(
      `[dev:electron] Strict Vite mode: port ${PORT} is already in use by another process. Aborting.`,
    );
    process.exit(1);
  }
  console.log(
    `[dev:electron] Reusing active Vite dev server on http://${HOST}:${PORT}`,
  );
} else {
  console.log(`[dev:electron] Starting Vite dev server on port ${PORT}...`);
  viteChild = spawn(
    "bun",
    ["run", "--cwd", "apps/desktop", "vite", "--port", String(PORT)],
    {
      cwd: root,
      stdio: "inherit",
    },
  );

  let viteExited = false;
  let viteExitCode = null;
  viteChild.on("exit", (code) => {
    viteExited = true;
    viteExitCode = code;
  });

  // Wait for port to become active, aborting immediately if child exits.
  // Cold Vite starts (dependency re-optimisation after lockfile changes) can
  // take well over a few seconds; allow the same 60s budget agent:dev uses.
  for (let i = 0; i < 300; i++) {
    if (viteExited) {
      console.error(
        `[dev:electron] Vite dev server exited prematurely with code ${viteExitCode ?? "unknown"}. Aborting.`,
      );
      process.exit(viteExitCode ?? 1);
    }
    await new Promise((r) => setTimeout(r, 200));
    if (await isPortOpen(PORT, HOST)) break;
  }

  if (!(await isPortOpen(PORT, HOST))) {
    console.error(`[dev:electron] Timed out waiting for Vite dev server on port ${PORT}.`);
    cleanup();
    process.exit(1);
  }
}

// 4. Launch Electron
console.log("[dev:electron] Launching Electron...");
const electronBin = path.join(root, "node_modules/.bin/electron");
const electronProc = spawn(
  electronBin,
  [`--remote-debugging-port=${CDP_PORT}`, "apps/desktop"],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: `http://${HOST}:${PORT}`,
    },
  },
);

function cleanup() {
  if (viteChild) {
    viteChild.kill("SIGTERM");
  }
}

electronProc.on("exit", (code) => {
  cleanup();
  process.exit(code ?? 0);
});

process.on("SIGINT", () => {
  cleanup();
  electronProc.kill("SIGINT");
});
process.on("SIGTERM", () => {
  cleanup();
  electronProc.kill("SIGTERM");
});
