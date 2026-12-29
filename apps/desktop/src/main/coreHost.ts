import {
  app,
  BrowserWindow,
  MessageChannelMain,
  utilityProcess,
  type UtilityProcess,
} from "electron";
import path from "node:path";
import fs from "node:fs";

type LifecycleSink = () => void;
type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

/**
 * Supervisor for the native core process (ADR-091 §1).
 *
 * Domain compute runs in a `utilityProcess`, so a panic or segfault in the
 * engine costs a restart, not the window. Main keeps lifecycle, dialogs, the
 * asset protocol, and this supervisor; it never loads the addon.
 */
export class CoreHost {
  private child: UtilityProcess | null = null;
  private pending = new Map<number, Pending>();
  private nextRequestId = 1;
  private readyPromise: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;
  private indexingCompleteSink: LifecycleSink | null = null;
  private window: BrowserWindow | null = null;
  private shuttingDown = false;
  /** Bumped per spawn so a recovery attempt can tell it was superseded. */
  private spawnToken = 0;
  /** Bumped per port broker attempt so a superseded pre-ready call drops cleanly. */
  private brokerToken = 0;
  /** A crash happened and the replacement has not re-attached the vault yet. */
  private needsRecovery = false;
  /** In-flight post-respawn vault re-attach; external RPCs wait on this. */
  private recoveryPromise: Promise<void> | null = null;

  /** Active vault root mirrored from the core's explicit `active-vault`
   *  announcements. The core owns the session; main only reads this mirror
   *  for asset/widget containment and respawn re-attach. */
  private activeVaultPath: string | null = null;

  setWindow(window: BrowserWindow): void {
    this.window = window;
  }

  /** Notified when the core reports `indexing-complete` on the lightweight
   *  lifecycle channel (memory trim / benchmark marker). */
  onIndexingComplete(sink: LifecycleSink): void {
    this.indexingCompleteSink = sink;
  }

  start(): void {
    if (this.child) return;
    this.spawn();
  }

  shutdown(): void {
    this.shuttingDown = true;
    this.child?.kill();
    this.child = null;
  }

  private resolveEntry(): string {
    const candidates = [
      path.join(app.getAppPath(), "dist/core/index.cjs"),
      path.resolve(__dirname, "../core/index.cjs"),
    ];
    const resolved = candidates.find((candidate) => fs.existsSync(candidate));
    if (!resolved) {
      throw new Error(
        `[CoreHost] dist/core/index.cjs not found in:\n${candidates.join("\n")}`,
      );
    }
    return resolved;
  }

  /** Resolve the addon once in main, where `app` and `resourcesPath` are real,
   *  and hand the path to the child instead of guessing from its bundle dir. */
  private resolveAddon(): string {
    const resourcesPath =
      (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ??
      "";
    const packaged = [
      path.join(resourcesPath, "native/libbasalt.node"),
      path.join(resourcesPath, "native/basalt.node"),
    ].find((candidate) => fs.existsSync(candidate));
    if (packaged) return packaged;

    // Development: a stale release build must not shadow a fresh debug build
    // (the two export different N-API surfaces). Pick the newest file.
    const devCandidates = [
      app.getAppPath(),
      path.resolve(app.getAppPath(), "../.."),
      path.resolve(app.getAppPath(), ".."),
    ]
      .flatMap((base) => [
        path.join(base, "target/release/libbasalt.node"),
        path.join(base, "target/debug/libbasalt.node"),
      ])
      .filter((candidate) => fs.existsSync(candidate))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    return devCandidates[0] ?? "";
  }

  private spawn(): void {
    if (this.child || this.shuttingDown) return;
    // argv[2] is the host userData dir: the core mirrors the GPU preference
    // there for the next boot (it cannot read `config.json` that early). Passed
    // as an argument rather than env because Chromium's Linux zygote hands the
    // utility process the zygote's environment, not this fork's.
    const child = utilityProcess.fork(
      this.resolveEntry(),
      [this.resolveAddon(), app.getPath("userData")],
      {
        // Belt and braces for hosts whose utility process does inherit env.
        env: { ...process.env, BASALT_USER_DATA_DIR: app.getPath("userData") },
        stdio: "inherit",
        serviceName: "Basalt Core",
      },
    );
    this.child = child;
    this.spawnToken += 1;
    this.readyPromise = new Promise<void>((resolve) => {
      this.readyResolve = resolve;
    });

    child.on("message", (message: unknown) => this.handleMessage(message));
    child.on("exit", (code) => this.handleExit(code));

    // A call that arrives during the respawn backoff spawns the child early,
    // so recovery hangs off the spawn rather than the timer alone.
    if (this.needsRecovery) {
      const token = this.spawnToken;
      const recovery = this.recoverAfterRespawn(token);
      this.recoveryPromise = recovery;
      const clearRecovery = () => {
        if (this.recoveryPromise === recovery) this.recoveryPromise = null;
      };
      void recovery.then(clearRecovery, clearRecovery);
    }
  }

  private handleMessage(message: unknown): void {
    const data = message as Record<string, unknown> | undefined;
    if (!data || typeof data.type !== "string") return;

    switch (data.type) {
      case "ready": {
        this.readyResolve?.();
        this.readyResolve = null;
        return;
      }
      case "active-vault": {
        this.activeVaultPath = typeof data.path === "string" ? data.path : null;
        return;
      }
      case "indexing-complete": {
        this.indexingCompleteSink?.();
        return;
      }
      case "plugin-event": {
        // Legacy plugin-topic relay for the preload IPC subscription; Main
        // does not parse or interpret the payload.
        const event = data.event;
        if (
          typeof event === "string" &&
          this.window &&
          !this.window.isDestroyed()
        ) {
          this.window.webContents.send(event, data.payload);
        }
        return;
      }
      case "stats-result":
      case "rpc-result": {
        const id = data.id as number | undefined;
        if (id === undefined) return;
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        if (data.ok) entry.resolve(data.result);
        else entry.reject(new Error(String(data.error)));
        return;
      }
    }
  }

  private handleExit(code: number): void {
    console.error(`[CoreHost] core exited with code ${code}`);
    this.spawnToken += 1;
    this.child = null;
    const failure = new Error(`core exited (${code})`);
    for (const entry of this.pending.values()) entry.reject(failure);
    this.pending.clear();
    this.readyPromise = null;
    this.readyResolve = null;

    if (this.shuttingDown) return;
    this.needsRecovery = true;

    // Respawn: a crash is a recoverable event. The renderer's port died with
    // the process, so broker a fresh one once the new child is ready — and
    // re-attach the active vault first, or every renderer read would meet an
    // empty session until the user switches vault by hand.
    setTimeout(() => {
      if (this.shuttingDown) return;
      this.spawn();
    }, 500);
  }

  /** Re-attach the vault, then hand the renderer a port for the new process. */
  private async recoverAfterRespawn(token: number): Promise<void> {
    await this.whenReady();
    // A second crash while waiting means its own recovery owns the new child.
    if (token !== this.spawnToken || this.shuttingDown) return;

    const vaultPath = this.activeVaultPath;
    if (vaultPath) {
      try {
        // Internal re-attach goes through callInternal, bypassing the
        // recoveryPromise wait below so this cannot deadlock on itself.
        await this.callInternal("set_vault", { path: vaultPath });
      } catch (error) {
        console.error(
          "[CoreHost] vault re-attach after respawn failed:",
          error,
        );
      }
    }
    if (!this.child || token !== this.spawnToken || this.shuttingDown) return;
    this.needsRecovery = false;

    if (this.window && !this.window.isDestroyed()) {
      await this.brokerPort(this.window);
    }
  }

  whenReady(): Promise<void> {
    if (!this.child) this.spawn();
    return this.readyPromise ?? Promise.resolve();
  }

  /** Wait out an in-flight respawn re-attach before posting external RPCs. */
  private async awaitRecovery(): Promise<void> {
    while (this.recoveryPromise) {
      const recovery = this.recoveryPromise;
      await recovery;
    }
  }

  activeVaultRoot(): string | null {
    return this.activeVaultPath;
  }

  /** Post one RPC without the recovery wait (internal re-attach path). */
  private async callInternal<T = unknown>(
    command: string,
    payload: unknown = {},
  ): Promise<T> {
    return (await this.postCommand(command, payload, "rpc")) as T;
  }

  private async postCommand(
    command: string,
    payload: unknown,
    messageType: "rpc",
  ): Promise<unknown> {
    const child = this.child;
    if (!child) throw new Error("[CoreHost] core process unavailable");
    const id = this.nextRequestId++;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    this.pending.set(id, { resolve, reject });
    child.postMessage({ type: messageType, id, command, payload });
    return promise;
  }

  async call<T = unknown>(command: string, payload: unknown = {}): Promise<T> {
    await this.whenReady();
    await this.awaitRecovery();
    return this.callInternal<T>(command, payload);
  }

  trim(): void {
    this.child?.postMessage({ type: "trim" });
  }

  setStatsEnabled(enabled: boolean): void {
    this.child?.postMessage({ type: "set-stats", enabled });
  }

  async stats(): Promise<string> {
    await this.whenReady();
    const child = this.child;
    if (!child) throw new Error("[CoreHost] core process unavailable");
    const id = this.nextRequestId++;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    this.pending.set(id, { resolve, reject });
    child.postMessage({ type: "stats", id });
    return (await promise) as string;
  }

  /** Create the renderer ↔ core channel and hand each end to its peer. */
  async brokerPort(window: BrowserWindow): Promise<void> {
    const token = ++this.brokerToken;
    await this.whenReady();
    if (!this.child || token !== this.brokerToken || window.isDestroyed()) return;
    const { port1, port2 } = new MessageChannelMain();
    this.child.postMessage({ type: "core-port" }, [port2]);
    window.webContents.postMessage("basalt:core-port", null, [port1]);
  }
}

export const coreHost = new CoreHost();
