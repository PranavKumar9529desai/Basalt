import { spawn } from "node:child_process";
import net from "node:net";

const PORT = 1420;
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

const open = await isPortOpen(PORT, HOST);
if (open) {
  console.log(
    `[dev-server] Vite is already running on http://${HOST}:${PORT}; reusing dev server for this instance.`
  );
  process.exit(0);
}

const bin = process.platform === "win32" ? "bun.cmd" : "bun";
const child = spawn(bin, ["run", "vite"], { stdio: "inherit" });

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});

process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
