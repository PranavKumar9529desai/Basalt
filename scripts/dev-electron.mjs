import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 1425;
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
const buildProc = spawn("bun", ["run", "--cwd", "apps/electron", "build"], {
  cwd: root,
  stdio: "inherit",
});

await new Promise((resolve, reject) => {
  buildProc.on("exit", (code) => {
    if (code === 0) resolve();
    else reject(new Error(`Electron build failed with code ${code}`));
  });
});

// 2. Ensure native binary is available
const fs = await import("node:fs");
const binDevNode = path.join(root, "target/debug/libbasalt.node");
const binDev = path.join(root, "target/debug/basalt.node");
const binRelNode = path.join(root, "target/release/libbasalt.node");
const binRel = path.join(root, "target/release/basalt.node");
if (!fs.existsSync(binDevNode) && !fs.existsSync(binDev) && !fs.existsSync(binRelNode) && !fs.existsSync(binRel)) {
  console.log("[dev:electron] Building native libbasalt.node binary...");
  const cargoProc = spawn("cargo", ["build", "-p", "basalt-napi"], { cwd: root, stdio: "inherit" });
  await new Promise((resolve) => cargoProc.on("exit", resolve));
  const soPath = path.join(root, "target/debug/libbasalt.so");
  const soAlt = path.join(root, "target/debug/libbasalt_napi.so");
  const src = fs.existsSync(soPath) ? soPath : (fs.existsSync(soAlt) ? soAlt : null);
  if (src) {
    fs.copyFileSync(src, binDevNode);
    fs.copyFileSync(src, binDev);
  }
}


// 3. Start Vite dev server if not already running
let viteChild = null;
const isOpen = await isPortOpen(PORT, HOST);
if (!isOpen) {
  console.log(`[dev:electron] Starting Vite dev server on port ${PORT}...`);
  viteChild = spawn("bun", ["run", "--cwd", "apps/tauri", "vite", "--port", String(PORT)], {
    cwd: root,
    stdio: "inherit",
  });

  // Wait for port to become active
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (await isPortOpen(PORT, HOST)) break;
  }
} else {
  console.log(`[dev:electron] Reusing active Vite dev server on http://${HOST}:${PORT}`);
}

// 4. Launch Electron
console.log("[dev:electron] Launching Electron...");
const electronBin = path.join(root, "node_modules/.bin/electron");
const electronProc = spawn(electronBin, ["apps/electron"], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_DEV_SERVER_URL: `http://${HOST}:${PORT}`,
  },
});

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
