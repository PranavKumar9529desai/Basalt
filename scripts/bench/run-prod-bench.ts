import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const binary = resolve(
  root,
  "apps/desktop/dist-packages/linux-unpacked/desktop",
);
if (!existsSync(binary)) {
  throw new Error("prod bench binary missing: run `bun run build:bench` first");
}

const argv = process.argv.slice(2);
const value = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

const values = (name: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === `--${name}` && argv[i + 1] !== undefined) {
      out.push(argv[i + 1]!);
    }
  }
  return out;
};

/** Fail before launch when a stale app still owns the CDP port. Otherwise
 *  the packaged app silently loses the DevTools bind, the runner attaches to
 *  the stale process, and `runBench` waits forever. */
function assertPortFree(port: number): Promise<void> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => {
      reject(
        new Error(
          error.code === "EADDRINUSE"
            ? `DevTools port ${port} is already in use; stop the stale app first`
            : `cannot probe DevTools port ${port}: ${error.message}`,
        ),
      );
    });
    probe.once("listening", () => probe.close(() => resolvePort()));
    probe.listen(port, "127.0.0.1");
  });
}

const surface = value("bench") ?? "all";
const tiers = values("tier");
const label = value("label") ?? `prod-${surface}`;
const timeout = Number(value("timeout") ?? 3_600_000);
const port = Number(value("port") ?? 9222);
const reportFile = value("report-file") ?? "benchmarks-summary.md";
const vault = resolve(root, value("vault") ?? "target/prod-bench-vault");
const tmp = resolve(root, value("tmp") ?? "target/prod-bench");
const out = resolve(root, value("out") ?? `target/prod-bench/${label}`);
await assertPortFree(port);

mkdirSync(vault, { recursive: true });
const welcome = resolve(vault, "Welcome.md");
if (!existsSync(welcome)) {
  writeFileSync(welcome, "# Prod bench\n\nVault for packaged benchmark runs.\n");
}
mkdirSync(tmp, { recursive: true });

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
env.TMPDIR = tmp;
// Native Wayland suppresses `wl_surface.frame` on unfocused/off-screen windows,
// stalling `requestAnimationFrame` in `settleBenchHost` and `frame()`. Prefer
// XWayland (`x11`) whenever `DISPLAY` is available unless explicitly overridden.
if (env.DISPLAY) {
  env.ELECTRON_OZONE_PLATFORM_HINT = env.ELECTRON_OZONE_PLATFORM_HINT ?? "x11";
  if (env.ELECTRON_OZONE_PLATFORM_HINT === "x11") {
    env.XDG_SESSION_TYPE = "x11";
  }
} else {
  env.WAYLAND_DISPLAY = env.WAYLAND_DISPLAY ?? "wayland-1";
  env.XDG_SESSION_TYPE = env.XDG_SESSION_TYPE ?? "wayland";
  env.ELECTRON_OZONE_PLATFORM_HINT =
    env.ELECTRON_OZONE_PLATFORM_HINT ?? "wayland";
}

const args = [
  resolve(root, "scripts/bench/memory-attribution.ts"),
  "--vault", vault,
  "--label", label,
  "--binary", binary,
  "--arg", "--no-sandbox",
  "--arg", `--remote-debugging-port=${port}`,
  "--port", String(port),
  ...(env.WAYLAND_DISPLAY ? ["--env", `WAYLAND_DISPLAY=${env.WAYLAND_DISPLAY}`] : []),
  ...(env.XDG_SESSION_TYPE ? ["--env", `XDG_SESSION_TYPE=${env.XDG_SESSION_TYPE}`] : []),
  "--env", `ELECTRON_OZONE_PLATFORM_HINT=${env.ELECTRON_OZONE_PLATFORM_HINT}`,
  "--bench", surface,
  ...tiers.flatMap((tier) => ["--tier", tier]),
  "--report-file", reportFile,
  "--out", out,
  "--wait-log", String.raw`^\[index\] complete$`,
  "--bench-timeout", String(timeout),
];

const child = Bun.spawn([process.execPath, ...args], {
  env,
  stdout: "inherit",
  stderr: "inherit",
});
const code = await child.exited;
if (code !== 0) process.exit(code);
console.log(`[prod-bench] reports: ${resolve(tmp, "basalt-reports")}`);
console.log(`[prod-bench] archive: ${out}`);
