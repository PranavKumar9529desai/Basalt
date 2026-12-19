/**
 * Launch the packaged VITE_BENCH=1 binary against the fixture vault with an
 * isolated profile, focused over X11 so rAF runs without compositor throttling.
 */
import { closeSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { openSession, type Session } from "../../agent/session";
import {
  SECONDARY_VAULT_NAME,
  PRIMARY_VAULT_NAME,
} from "./fixture";

export interface LaunchedApp {
  api: Session;
  port: number;
  rootPid: number;
  profileRoot: string;
  appLogPath: string;
  close: () => Promise<void>;
}

export interface LaunchOptions {
  binary: string;
  vaultPath: string;
  secondaryVaultPath: string;
  outDir: string;
  keepProfile?: boolean;
  port?: number;
}

async function allocateFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.once("listening", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => {
        if (port > 0) resolvePort(port);
        else reject(new Error("failed to allocate a DevTools port"));
      });
    });
    probe.listen(0, "127.0.0.1");
  });
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function stopProcessGroup(rootPid: number): Promise<void> {
  if (!pidAlive(rootPid)) return;
  try {
    process.kill(-rootPid, "SIGTERM");
  } catch {
    try {
      process.kill(rootPid, "SIGTERM");
    } catch {
      // already gone
    }
  }
  const softDeadline = Date.now() + 3_000;
  while (Date.now() < softDeadline && pidAlive(rootPid)) {
    await delay(50);
  }
  if (pidAlive(rootPid)) {
    try {
      process.kill(-rootPid, "SIGKILL");
    } catch {
      try {
        process.kill(rootPid, "SIGKILL");
      } catch {
        // already gone
      }
    }
  }
}

function focusOverHyprland(pid: number): void {
  const result = Bun.spawnSync(
    ["hyprctl", "eval", `hl.dispatch(hl.dsp.focus({ window = "pid:${pid}" }))`],
    { stdout: "ignore", stderr: "ignore" },
  );
  if (result.exitCode !== 0) {
    // Hosts without Hyprland still run over X11; focus emulation covers them.
  }
}

function writeProfileConfig(dataDir: string, vaultPath: string, secondaryPath: string): void {
  const appData = path.join(dataDir, "com.basalt.desktop");
  mkdirSync(appData, { recursive: true });
  writeFileSync(
    path.join(appData, "config.json"),
    `${JSON.stringify(
      {
        last_vault: vaultPath,
        vaults: [
          {
            id: "prompt-parity-primary",
            path: vaultPath,
            name: PRIMARY_VAULT_NAME,
            last_opened: 1797744000,
          },
          {
            id: "prompt-parity-secondary",
            path: secondaryPath,
            name: SECONDARY_VAULT_NAME,
            last_opened: 1797657600,
          },
        ],
        cached_splash_rgb: null,
        settings: { theme: "dark", templateFolder: "Templates" },
      },
      null,
      2,
    )}\n`,
  );
}

async function waitForFixtureIndex(api: Session, vaultPath: string): Promise<void> {
  const deadline = Date.now() + 45_000;
  for (;;) {
    try {
      const result = await api.call<{ items: Array<{ path: string }> }>("search", {
        query: "Project Atlas",
        limit: 10,
      });
      if (result.items.some((item) => item.path === "Projects/Project Atlas.md")) {
        return;
      }
    } catch {
      // Vault still booting; keep polling until the deadline.
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `fixture vault did not finish indexing within 45s (vault ${vaultPath})`,
      );
    }
    await delay(150);
  }
}

export async function launchApp(options: LaunchOptions): Promise<LaunchedApp> {
  const { binary, vaultPath, secondaryVaultPath, outDir } = options;
  const profileRoot = mkdtempSync(path.join(os.tmpdir(), "bpp-"));
  const dataDir = path.join(profileRoot, "data");
  const cacheDir = path.join(profileRoot, "cache");
  const configDir = path.join(profileRoot, "config");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  writeProfileConfig(dataDir, vaultPath, secondaryVaultPath);

  const port = options.port ?? (await allocateFreePort());
  const appLogPath = path.join(outDir, "app.log");
  mkdirSync(outDir, { recursive: true });
  const logFd = openSync(appLogPath, "w");

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    XDG_DATA_HOME: dataDir,
    XDG_CACHE_HOME: cacheDir,
    XDG_CONFIG_HOME: configDir,
    BASALT_CDP: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;

  const args = [
    "--no-sandbox",
    `--remote-debugging-port=${port}`,
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
  ];
  if (process.platform === "linux" && env.DISPLAY && env.BASALT_BENCH_WAYLAND !== "1") {
    env.ELECTRON_OZONE_PLATFORM_HINT = "x11";
    env.OZONE_PLATFORM = "x11";
    env.XDG_SESSION_TYPE = "x11";
    args.push("--ozone-platform=x11");
  }

  const proc = Bun.spawn([binary, ...args], {
    cwd: process.cwd(),
    env,
    detached: true,
    stdout: logFd,
    stderr: logFd,
  });
  closeSync(logFd);
  const rootPid = proc.pid;

  let api: Session | null = null;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    try {
      api?.close();
    } catch {
      // ignore close failures during teardown
    }
    await stopProcessGroup(rootPid);
    if (!options.keepProfile) {
      rmSync(profileRoot, { recursive: true, force: true });
    }
  };

  try {
    api = await openSession({
      port,
      waitMs: 60_000,
      registryTimeoutMs: 60_000,
      timeoutMs: 20_000,
    });
    if (api.info.build !== "bench") {
      throw new Error(
        `agent registry build is "${api.info.build}", expected "bench" (VITE_BENCH=1 binary)`,
      );
    }
    if (!api.info.mutate) {
      throw new Error(
        "agent registry is read-only (VITE_AGENT_MUTATE=0); prompt-parity needs mutating tools",
      );
    }
    await api.cdp.send("Page.bringToFront").catch(() => undefined);
    await api.cdp
      .send("Emulation.setFocusEmulationEnabled", { enabled: true })
      .catch(() => undefined);
    focusOverHyprland(rootPid);
    await waitForFixtureIndex(api, vaultPath);
    await api.cdp
      .evaluate("document.fonts.ready.then(() => true)", {
        awaitPromise: true,
        returnByValue: true,
      })
      .catch(() => undefined);
    return { api, port, rootPid, profileRoot, appLogPath, close };
  } catch (error) {
    await close();
    throw error;
  }
}
