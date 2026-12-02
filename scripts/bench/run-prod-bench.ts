import { existsSync, mkdirSync, writeFileSync } from "node:fs";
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

const surface = value("bench") ?? "all";
const label = value("label") ?? `prod-${surface}`;
const timeout = Number(value("timeout") ?? 3_600_000);
const reportFile = value("report-file") ?? "benchmarks-summary.md";
const vault = resolve(root, value("vault") ?? "target/prod-bench-vault");
const tmp = resolve(root, value("tmp") ?? "target/prod-bench");
const out = resolve(root, value("out") ?? `target/prod-bench/${label}`);

mkdirSync(vault, { recursive: true });
const welcome = resolve(vault, "Welcome.md");
if (!existsSync(welcome)) {
  writeFileSync(welcome, "# Prod bench\n\nVault for packaged benchmark runs.\n");
}
mkdirSync(tmp, { recursive: true });

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
env.TMPDIR = tmp;
env.WAYLAND_DISPLAY = env.WAYLAND_DISPLAY ?? "wayland-1";
env.XDG_SESSION_TYPE = env.XDG_SESSION_TYPE ?? "wayland";
env.ELECTRON_OZONE_PLATFORM_HINT =
  env.ELECTRON_OZONE_PLATFORM_HINT ?? "wayland";

const args = [
  resolve(root, "scripts/bench/memory-attribution.ts"),
  "--vault", vault,
  "--label", label,
  "--binary", binary,
  "--arg", "--no-sandbox",
  "--arg", "--remote-debugging-port=9222",
  "--env", `WAYLAND_DISPLAY=${env.WAYLAND_DISPLAY}`,
  "--env", `XDG_SESSION_TYPE=${env.XDG_SESSION_TYPE}`,
  "--env", `ELECTRON_OZONE_PLATFORM_HINT=${env.ELECTRON_OZONE_PLATFORM_HINT}`,
  "--bench", surface,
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
